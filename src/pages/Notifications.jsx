import { Link } from "react-router-dom";
import { Bell, RefreshCw } from "lucide-react";
import { api } from "../api";
import { date, ErrorNotice, Loading } from "../components";
import { useStore } from "../context";
import { useResource } from "../hooks";
import { useOrderUpdates } from "../realtime";
import { LiveStatus } from "./Orders";

export default function Notifications() {
  const { user } = useStore();
  const result = useResource(api.notifications, [user.id]);
  const orders = useResource(
    (signal) => api.orders({ limit: 50 }, signal),
    [user.id],
  );
  useOrderUpdates(
    orders.data?.items.map((order) => order.id) || [],
    result.reload,
  );
  return (
    <main className="orders-page">
      <div className="order-heading">
        <div>
          <p className="eyebrow">Your account</p>
          <h1>In the loop.</h1>
        </div>
        <div className="page-actions">
          <LiveStatus />
          <button
            className="icon-button"
            aria-label="Refresh notifications"
            disabled={result.loading}
            onClick={result.reload}
          >
            <RefreshCw size={18} />
          </button>
        </div>
      </div>
      <ErrorNotice message={result.error} retry={result.reload} />
      {result.loading ? (
        <Loading>Loading notifications</Loading>
      ) : !result.data?.length && !result.error ? (
        <div className="empty orders-empty">
          <Bell size={30} />
          <p>You are all caught up.</p>
          <span>Updates about your orders will appear here.</span>
        </div>
      ) : (
        <div className="notification-list">
          {result.data?.map((notification) => {
            const orderId =
              /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.exec(
                notification.message,
              )?.[0];
            return (
              <article className="notification-item" key={notification.id}>
                <Bell size={18} />
                <div>
                  <p>{notification.message}</p>
                  <time dateTime={notification.createdAt}>
                    {date(notification.createdAt)}
                  </time>
                  {orderId && (
                    <Link className="text-link" to={`/orders/${orderId}`}>
                      View order
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
