import { useEffect, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  RefreshCw,
  X,
} from "lucide-react";
import { mediaUrl } from "./api";

export const fallbackImages = [
  "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=85",
  "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=85",
  "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=85",
  "https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=900&q=85",
  "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=85",
  "https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=900&q=85",
];
export const money = (value) => `$${Number(value || 0).toFixed(2)}`;
export const date = (value) =>
  new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const statuses = [
  "pending",
  "confirmed",
  "shipped",
  "delivered",
  "cancelled",
];

export function ProductImage({ product, index = 0, ...props }) {
  return (
    <img
      src={
        mediaUrl(product?.imageUrl) ||
        fallbackImages[index % fallbackImages.length]
      }
      alt={product?.name || ""}
      loading="lazy"
      onError={(event) => {
        event.currentTarget.onerror = null;
        event.currentTarget.src = "/product-placeholder.svg";
      }}
      {...props}
    />
  );
}

export function Loading({ children = "Loading…" }) {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={20} />
      {children}
    </div>
  );
}

export function ErrorNotice({ message, retry, onRetry }) {
  retry = retry || onRetry;
  if (!message) return null;
  return (
    <div className="error-banner" role="alert">
      <span>{message}</span>
      {retry && (
        <button onClick={retry}>
          <RefreshCw size={15} /> Try again
        </button>
      )}
    </div>
  );
}

export function Pagination({ data, onPage, noun = "results" }) {
  if (!data || !data.total) return null;
  return (
    <div className="pagination">
      <span>
        {data.total} {noun}
      </span>
      <div>
        <button
          aria-label="Previous page"
          disabled={data.page <= 1}
          onClick={() => onPage(data.page - 1)}
        >
          <ChevronLeft size={17} />
        </button>
        <span aria-live="polite">
          {data.page} / {data.totalPages}
        </span>
        <button
          aria-label="Next page"
          disabled={data.page >= data.totalPages}
          onClick={() => onPage(data.page + 1)}
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}

export function Status({ value }) {
  return <span className={`status ${value}`}>{value}</span>;
}

export function Stock({ product }) {
  return (
    <div className="stock" role="status">
      {product.stock === null
        ? "Stock is temporarily unavailable"
        : product.stock === 0
          ? "Out of stock"
          : `${product.stock} available`}
    </div>
  );
}

// Native dialogs provide keyboard focus containment, Escape and focus restoration.
export function Dialog({
  children,
  title,
  onClose,
  className = "",
  busy = false,
}) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const previousFocus = document.activeElement;
    dialog.showModal();
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = before;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog-shell ${className}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current && !busy) onClose();
      }}
    >
      <div className="modal">
        <button
          className="close"
          aria-label={`Close ${title}`}
          disabled={busy}
          onClick={onClose}
        >
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
