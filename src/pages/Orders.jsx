import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Package, RefreshCw } from "lucide-react";
import { api } from "../api";
import {
  date,
  ErrorNotice,
  Loading,
  money,
  Pagination,
  Status,
  statuses,
} from "../components";
import { useStore } from "../context";
import { useResource } from "../hooks";
import { useOrderUpdates, useRealtime } from "../realtime";

export function LiveStatus() {
  const { status } = useRealtime();
  return (
    <span className={`live-status ${status}`} role="status">
      <i />
      {status === "connected"
        ? "Live updates"
        : status === "connecting"
          ? "Connecting…"
          : "Periodic updates"}
    </span>
  );
}

export default function Orders() {
  const { user } = useStore();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get("page")) || 1);
  const result = useResource(
    (signal) => api.orders({ page }, signal),
    [page, user.id],
  );
  useOrderUpdates(
    result.data?.items.map((order) => order.id) || [],
    result.reload,
  );
  return (
    <main className="orders-page">
      <div className="order-heading">
        <div>
          <p className="eyebrow">
            {user.role === "admin" ? "All customers" : "Your account"}
          </p>
          <h1>{user.role === "admin" ? "All orders." : "Your orders."}</h1>
        </div>
        <div className="page-actions">
          <LiveStatus />
          <button
            className="icon-button"
            aria-label="Refresh orders"
            disabled={result.loading}
            onClick={result.reload}
          >
            <RefreshCw size={18} />
          </button>
        </div>
      </div>
      <ErrorNotice message={result.error} retry={result.reload} />
      {result.loading ? (
        <Loading>Loading orders</Loading>
      ) : !result.data?.items.length && !result.error ? (
        <div className="empty orders-empty">
          <Package size={30} />
          <p>No orders yet.</p>
          <Link className="text-link" to="/">
            Explore the collection
          </Link>
        </div>
      ) : (
        <>
          <div className="orders-list">
            {result.data?.items.map((order) => (
              <Link
                className="order-row"
                to={`/orders/${order.id}`}
                key={order.id}
              >
                <div>
                  <span className="order-number">#{order.id.slice(0, 8)}</span>
                  <p>{date(order.createdAt)}</p>
                </div>
                <div>
                  <span>
                    {order.items.reduce((sum, item) => sum + item.quantity, 0)}{" "}
                    pieces
                  </span>
                  <p>
                    View order <ArrowRight size={12} />
                  </p>
                </div>
                <strong>{money(order.totalPrice)}</strong>
                <Status value={order.status} />
              </Link>
            ))}
          </div>
          <Pagination
            data={result.data}
            noun="orders"
            onPage={(page) => setParams({ page: String(page) })}
          />
        </>
      )}
    </main>
  );
}

export function OrderDetails() {
  const { id } = useParams();
  const { user } = useStore();
  const result = useResource((signal) => api.order(id, signal), [id, user.id]);
  useOrderUpdates(result.data ? [id] : [], result.reload);
  const order = result.data;
  const productIds = [
    ...new Set(order?.items.map((item) => item.productId) || []),
  ]
    .sort()
    .join(",");
  const products = useResource(
    async (signal) => {
      const list = await Promise.all(
        productIds
          .split(",")
          .filter(Boolean)
          .map((productId) => api.product(productId, signal).catch(() => null)),
      );
      return Object.fromEntries(
        list.filter(Boolean).map((product) => [product.id, product]),
      );
    },
    [productIds],
  );
  const current = statuses.indexOf(order?.status);
  return (
    <main className="orders-page tracking-page">
      <Link className="back-link" to="/orders">
        <ArrowLeft size={16} /> Back to orders
      </Link>
      <ErrorNotice message={result.error} retry={result.reload} />
      {result.loading ? (
        <Loading>Loading order</Loading>
      ) : (
        order && (
          <>
            <div className="order-heading">
              <div>
                <p className="eyebrow">Placed {date(order.createdAt)}</p>
                <h1>
                  Order{" "}
                  <span className="order-title-id">
                    #{order.id.slice(0, 8)}
                  </span>
                </h1>
                <span className="order-full-id">{order.id}</span>
              </div>
              <div className="page-actions">
                <LiveStatus />
                <button
                  className="icon-button"
                  aria-label="Refresh order"
                  onClick={result.reload}
                >
                  <RefreshCw size={18} />
                </button>
              </div>
            </div>
            <div className="tracking-panel">
              <Status value={order.status} />
              {order.status === "cancelled" ? (
                <p>This order has been cancelled.</p>
              ) : (
                <ol className="tracking-steps">
                  {statuses
                    .filter((status) => status !== "cancelled")
                    .map((status, index) => (
                      <li
                        key={status}
                        className={index <= current ? "reached" : ""}
                        aria-current={index === current ? "step" : undefined}
                      >
                        <span>{index + 1}</span>
                        <strong>{status}</strong>
                      </li>
                    ))}
                </ol>
              )}
            </div>
            <section className="order-detail-panel">
              <h2>Your selection</h2>
              {order.items.map((item) => (
                <div
                  className="order-detail-item"
                  key={item.id || item.productId}
                >
                  <div>
                    <Link to={`/products/${item.productId}`}>
                      {products.data?.[item.productId]?.name ||
                        `Product #${item.productId.slice(0, 8)}`}
                    </Link>
                    <p>
                      {item.quantity} × {money(item.unitPrice)}
                    </p>
                  </div>
                  <strong>
                    {money(Number(item.unitPrice) * item.quantity)}
                  </strong>
                </div>
              ))}
              <div className="order-total">
                <span>Order total</span>
                <strong>{money(order.totalPrice)}</strong>
              </div>
            </section>
          </>
        )
      )}
    </main>
  );
}
