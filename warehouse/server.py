import json
import logging
import os
import re
import socket
from datetime import datetime, timezone
from concurrent import futures

import grpc
from psycopg_pool import ConnectionPool

import warehouse_pb2 as pb
import warehouse_pb2_grpc as rpc

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5434/warehouse"
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS stock (
    product_id uuid PRIMARY KEY,
    quantity integer NOT NULL CHECK (quantity >= 0)
);

CREATE TABLE IF NOT EXISTS reservations (
    order_id uuid NOT NULL,
    product_id uuid NOT NULL,
    quantity integer NOT NULL,
    PRIMARY KEY (order_id, product_id)
);
"""


# The pool can report connection details through Python logging.
pool_logger = logging.getLogger("psycopg.pool")
pool_logger.addHandler(logging.NullHandler())
pool_logger.propagate = False
pool = ConnectionPool(DATABASE_URL, open=False)

CORRELATION_PATTERN = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
)


def write_log(event, **fields):
    print(
        json.dumps({
            "timestamp": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "service": "warehouse",
            "instance": socket.gethostname(),
            "event": event,
            **fields,
        }),
        flush=True,
    )


class RequestLogInterceptor(grpc.ServerInterceptor):
    def intercept_service(self, continuation, details):
        handler = continuation(details)
        if handler is None or handler.unary_unary is None:
            return handler
        correlation_id = next(
            (value for key, value in (details.invocation_metadata or ())
             if key == "x-correlation-id" and CORRELATION_PATTERN.fullmatch(value)),
            None,
        )
        rpc_name = details.method.rsplit("/", 1)[-1]

        def traced(request, context):
            outcome = "error"
            try:
                response = handler.unary_unary(request, context)
                outcome = "ok"
                return response
            except Exception:
                if context.code() is None:
                    context.abort(grpc.StatusCode.INTERNAL, "Warehouse operation failed")
                raise
            finally:
                write_log("rpc.completed", rpc=rpc_name, correlation_id=correlation_id, outcome=outcome)

        return grpc.unary_unary_rpc_method_handler(
            traced,
            request_deserializer=handler.request_deserializer,
            response_serializer=handler.response_serializer,
        )



class OutOfStock(Exception):
    pass


class Warehouse(rpc.WarehouseServicer):
    def GetStock(self, request, context):
        with pool.connection() as conn:
            row = conn.execute(
                "SELECT quantity FROM stock WHERE product_id = %s",
                (request.product_id,),
            ).fetchone()
        return pb.Stock(product_id=request.product_id, quantity=row[0] if row else 0)

    def SetStock(self, request, context):
        if request.quantity < 0:
            context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Quantity cannot be negative")
        with pool.connection() as conn:
            conn.execute(
                """INSERT INTO stock (product_id, quantity) VALUES (%s, %s)
                   ON CONFLICT (product_id) DO UPDATE SET quantity = EXCLUDED.quantity""",
                (request.product_id, request.quantity),
            )
        return request

    def ReserveStock(self, request, context):
        if any(item.quantity <= 0 for item in request.items):
            context.abort(grpc.StatusCode.INVALID_ARGUMENT, "Quantities must be positive")
        try:
            with pool.connection() as conn:
                # Same order every time, so two orders never wait on each other forever.
                for item in sorted(request.items, key=lambda i: i.product_id):
                    reserved = conn.execute(
                        """UPDATE stock SET quantity = quantity - %s
                           WHERE product_id = %s AND quantity >= %s""",
                        (item.quantity, item.product_id, item.quantity),
                    ).rowcount
                    if reserved == 0:
                        raise OutOfStock(item.product_id)
                    conn.execute(
                        "INSERT INTO reservations (order_id, product_id, quantity) VALUES (%s, %s, %s)",
                        (request.order_id, item.product_id, item.quantity),
                    )
        except OutOfStock as error:
            context.abort(grpc.StatusCode.FAILED_PRECONDITION, f"Not enough stock for product {error}")
        return pb.Empty()

    def ReleaseStock(self, request, context):
        with pool.connection() as conn:
            conn.execute(
                """WITH released AS (
                       DELETE FROM reservations WHERE order_id = %s
                       RETURNING product_id, quantity
                   )
                   UPDATE stock SET quantity = stock.quantity + released.quantity
                   FROM released WHERE stock.product_id = released.product_id""",
                (request.order_id,),
            )
        return pb.Empty()



def serve():
    pool.open()
    with pool.connection() as conn:
        conn.execute(SCHEMA)

    server = grpc.server(
        futures.ThreadPoolExecutor(max_workers=10),
        interceptors=[RequestLogInterceptor()],
    )
    rpc.add_WarehouseServicer_to_server(Warehouse(), server)
    server.add_insecure_port("[::]:50051")
    server.start()
    write_log("warehouse.ready")
    server.wait_for_termination()


if __name__ == "__main__":
    try:
        serve()
    except Exception:
        write_log("warehouse.startup_failed")
        raise SystemExit(1) from None
