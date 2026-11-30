import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  LockKeyhole,
  Pencil,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { api } from "../api";
import {
  date,
  Dialog,
  ErrorNotice,
  Loading,
  money,
  Pagination,
  ProductImage,
  Status,
  statuses,
} from "../components";
import { useStore } from "../context";
import { useResource } from "../hooks";
import { useOrderUpdates } from "../realtime";
import { LiveStatus } from "./Orders";
import ProductForm from "./ProductForm";

export default function Admin() {
  const { user, setNotice } = useStore();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "overview";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const products = useResource(
    (signal) => api.products({ page: tab === "products" ? page : 1 }, signal),
    [tab, page],
  );
  const orders = useResource(
    (signal) => api.orders({ page: tab === "orders" ? page : 1 }, signal),
    [tab, page, user.id],
  );
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useOrderUpdates([], orders.reload);
  function changeTab(tab) {
    setParams({ tab });
    setError("");
  }
  function saved() {
    setEdit(null);
    changeTab("products");
    products.reload();
    setNotice("Product and stock saved.");
  }
  async function openEdit(id) {
    setBusy(id);
    setError("");
    try {
      setEdit(await api.product(id));
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy("");
    }
  }
  async function statusChange(id, status) {
    setBusy(id);
    setError("");
    try {
      await api.updateOrderStatus(id, status);
      orders.reload();
      setNotice("Order status updated.");
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy("");
    }
  }
  const productList = products.data?.items || [];
  const orderList = orders.data?.items || [];
  return (
    <main className="admin-page">
      <div className="admin-head">
        <div>
          <p className="eyebrow">
            <Sparkles size={14} /> Workspace / admin
          </p>
          <h1>
            Good work,
            <br />
            <em>well managed.</em>
          </h1>
        </div>
        <div className="page-actions">
          <LiveStatus />
          <span className="admin-profile">
            <LockKeyhole size={16} /> Admin access
          </span>
        </div>
      </div>
      <div className="admin-tabs">
        {["overview", "products", "orders"].map((value) => (
          <button
            key={value}
            className={tab === value ? "selected" : ""}
            onClick={() => changeTab(value)}
          >
            {value}
            {value !== "overview" && (
              <span>
                {(value === "products" ? products : orders).data?.total ?? "…"}
              </span>
            )}
          </button>
        ))}
        <button className="admin-add" onClick={() => changeTab("new")}>
          + New product
        </button>
      </div>
      <ErrorNotice message={error} />
      <ErrorNotice message={products.error} retry={products.reload} />
      <ErrorNotice message={orders.error} retry={orders.reload} />
      {tab === "new" ? (
        <section className="admin-form-panel">
          <div>
            <p className="eyebrow">Catalog / new entry</p>
            <h2>A new object.</h2>
            <p className="muted">
              Add the details, an image and the quantity available to order.
            </p>
          </div>
          <ProductForm onSaved={saved} onCancel={() => changeTab("products")} />
        </section>
      ) : products.loading || orders.loading ? (
        <Loading>Loading workspace</Loading>
      ) : tab === "overview" ? (
        <>
          <div className="metric-grid">
            <div>
              <span>Products</span>
              <strong>{products.data?.total ?? "—"}</strong>
              <small>in the collection</small>
            </div>
            <div>
              <span>Orders</span>
              <strong>{orders.data?.total ?? "—"}</strong>
              <small>across all customers</small>
            </div>
            <div>
              <span>Pending on this page</span>
              <strong>
                {orderList.filter((order) => order.status === "pending").length}
              </strong>
              <small>latest {orderList.length} orders</small>
            </div>
            <div>
              <span>Order value on this page</span>
              <strong>
                {money(
                  orderList
                    .filter((order) => order.status !== "cancelled")
                    .reduce((sum, order) => sum + Number(order.totalPrice), 0),
                )}
              </strong>
              <small>excluding cancelled orders</small>
            </div>
          </div>
          <div className="admin-columns">
            <section className="admin-panel">
              <div className="panel-head">
                <h2>Recent products</h2>
                <button
                  aria-label="Manage products"
                  onClick={() => changeTab("products")}
                >
                  <ArrowRight size={16} />
                </button>
              </div>
              {productList.slice(0, 5).map((product, index) => (
                <div className="admin-product-line" key={product.id}>
                  <ProductImage product={product} index={index} />
                  <div>
                    <strong>{product.name}</strong>
                    <span>{product.category}</span>
                  </div>
                  <b>{money(product.price)}</b>
                </div>
              ))}
              {!productList.length && (
                <div className="empty small-empty">No products yet.</div>
              )}
            </section>
            <section className="admin-panel">
              <div className="panel-head">
                <h2>Recent orders</h2>
                <button
                  aria-label="Manage orders"
                  onClick={() => changeTab("orders")}
                >
                  <ArrowRight size={16} />
                </button>
              </div>
              {orderList.slice(0, 5).map((order) => (
                <Link
                  className="admin-order-line"
                  to={`/orders/${order.id}`}
                  key={order.id}
                >
                  <div>
                    <strong>#{order.id.slice(0, 8)}</strong>
                    <span>{date(order.createdAt)}</span>
                  </div>
                  <b>{money(order.totalPrice)}</b>
                  <Status value={order.status} />
                </Link>
              ))}
              {!orderList.length && (
                <div className="empty small-empty">No orders yet.</div>
              )}
            </section>
          </div>
        </>
      ) : tab === "products" ? (
        <section className="admin-panel table-panel">
          <div className="panel-head">
            <h2>Product management</h2>
            <button aria-label="Refresh products" onClick={products.reload}>
              <RefreshCw size={16} />
            </button>
          </div>
          <div className="admin-table">
            {productList.map((product, index) => (
              <div className="admin-table-row" key={product.id}>
                <ProductImage product={product} index={index} />
                <div>
                  <strong>{product.name}</strong>
                  <span>{product.category}</span>
                </div>
                <span>{money(product.price)}</span>
                <button
                  className="edit-button"
                  aria-label={`Edit ${product.name}`}
                  disabled={!!busy}
                  onClick={() => openEdit(product.id)}
                >
                  <Pencil size={14} />
                  {busy === product.id ? "Loading…" : "Edit & stock"}
                </button>
              </div>
            ))}
            {!productList.length && (
              <div className="empty">
                No products yet. Add your first object.
              </div>
            )}
          </div>
          <Pagination
            data={products.data}
            noun="products"
            onPage={(page) => setParams({ tab, page: String(page) })}
          />
        </section>
      ) : (
        <section className="admin-panel table-panel">
          <div className="panel-head">
            <h2>Order management</h2>
            <button
              aria-label="Refresh order management"
              onClick={orders.reload}
            >
              <RefreshCw size={16} />
            </button>
          </div>
          <div className="admin-table order-table">
            {orderList.map((order) => (
              <div className="admin-table-row" key={order.id}>
                <div>
                  <Link to={`/orders/${order.id}`}>
                    <strong>#{order.id.slice(0, 8)}</strong>
                  </Link>
                  <span>{date(order.createdAt)}</span>
                </div>
                <div>
                  <span>
                    {order.items.reduce((sum, item) => sum + item.quantity, 0)}{" "}
                    pieces
                  </span>
                  <span>Customer #{order.userId.slice(0, 8)}</span>
                </div>
                <strong>{money(order.totalPrice)}</strong>
                <select
                  aria-label={`Status for order ${order.id.slice(0, 8)}`}
                  value={order.status}
                  disabled={!!busy}
                  onChange={(event) =>
                    statusChange(order.id, event.target.value)
                  }
                >
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            {!orderList.length && <div className="empty">No orders yet.</div>}
          </div>
          <Pagination
            data={orders.data}
            noun="orders"
            onPage={(page) => setParams({ tab, page: String(page) })}
          />
        </section>
      )}
      {edit && (
        <Dialog
          title="edit product"
          onClose={() => {
            setEdit(null);
            products.reload();
          }}
          className="edit-dialog"
        >
          <div className="edit-content">
            <h2>Edit product</h2>
            <ProductForm
              product={edit}
              onSaved={saved}
              onCancel={() => {
                setEdit(null);
                products.reload();
              }}
            />
          </div>
        </Dialog>
      )}
    </main>
  );
}
