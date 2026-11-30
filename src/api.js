import { clearSession, getToken } from "./storage";

const API_BASE = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");
const apiOrigin = new URL(API_BASE, window.location.origin).origin;
export const socketUrl = import.meta.env.VITE_SOCKET_URL || apiOrigin;

export class ApiError extends Error {
  constructor(message, status = 0, payload = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

async function request(path, { auth = true, signal, ...options } = {}) {
  const token = auth ? getToken() : "";
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const timeout = AbortSignal.timeout(15000);
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(
      timeout.aborted
        ? "The request timed out. Please check your connection."
        : "Unable to reach the store. Please check your connection and try again.",
    );
  }
  const data =
    response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && token && token === getToken()) {
      clearSession();
      window.dispatchEvent(new Event("ff:session-expired"));
    }
    const message =
      data?.error?.message ||
      data?.message ||
      `Request failed (${response.status}). Please try again.`;
    throw new ApiError(
      Array.isArray(message) ? message.join(". ") : String(message),
      response.status,
      data,
    );
  }
  if (data === null && response.status !== 204)
    throw new ApiError(
      "The store returned an unexpected response. Please try again.",
    );
  return data;
}

export function paginate(data) {
  const items = Array.isArray(data) ? data : data.items;
  if (!Array.isArray(items))
    throw new ApiError("The store returned an invalid list. Please try again.");
  const total = Array.isArray(data) ? items.length : Number(data.total);
  const page = Number(data.page) || 1;
  const limit = Number(data.limit) || Math.max(items.length, 1);
  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

function pageQuery({ page = 1, limit = 12, ...filters } = {}) {
  const params = new URLSearchParams({ page, limit });
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return params;
}

export const api = {
  register: (payload) =>
    request("/auth/register", {
      auth: false,
      method: "POST",
      body: JSON.stringify(payload),
    }),
  login: (payload) =>
    request("/auth/login", {
      auth: false,
      method: "POST",
      body: JSON.stringify(payload),
    }),
  me: (signal) => request("/users/me", { signal }),
  products: (query, signal) =>
    request(`/products?${pageQuery(query)}`, { auth: false, signal }).then(
      paginate,
    ),
  categories: (signal) =>
    request("/products/categories", { auth: false, signal }),
  product: (id, signal) =>
    request(`/products/${encodeURIComponent(id)}`, { auth: false, signal }),
  orders: (query, signal) =>
    request(`/orders?${pageQuery(query)}`, { signal }).then(paginate),
  order: (id, signal) =>
    request(`/orders/${encodeURIComponent(id)}`, { signal }),
  createOrder: (items) =>
    request("/orders", { method: "POST", body: JSON.stringify({ items }) }),
  notifications: (signal) => request("/notifications", { signal }),
  createProduct: (form) => request("/products", { method: "POST", body: form }),
  updateProduct: (id, changes) =>
    request(`/products/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    }),
  setStock: (id, quantity) =>
    request(`/products/${encodeURIComponent(id)}/stock`, {
      method: "PUT",
      body: JSON.stringify({ quantity }),
    }),
  updateOrderStatus: (id, status) =>
    request(`/orders/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
};

export function mediaUrl(url) {
  if (typeof url !== "string" || !url) return "";
  try {
    const resolved = new URL(url, apiOrigin);
    return ["http:", "https:"].includes(resolved.protocol) ? resolved.href : "";
  } catch {
    return "";
  }
}
