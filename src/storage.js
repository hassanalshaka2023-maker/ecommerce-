export function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function saveSession(data) {
  localStorage.setItem("ff_token", data.accessToken);
  localStorage.setItem("ff_user", JSON.stringify(data.user));
}

export function getToken() {
  try {
    return localStorage.getItem("ff_token");
  } catch {
    return null;
  }
}

export function clearSession() {
  localStorage.removeItem("ff_token");
  localStorage.removeItem("ff_user");
}

export function readCart() {
  const cart = readStored("ff_cart", []);
  if (!Array.isArray(cart)) return [];
  const seen = new Set();
  return cart.filter((item) => {
    if (
      !item ||
      typeof item.id !== "string" ||
      seen.has(item.id) ||
      !Number.isSafeInteger(item.qty) ||
      item.qty < 1 ||
      item.qty > 2147483647 ||
      !Number.isFinite(Number(item.price)) ||
      Number(item.price) < 0 ||
      typeof item.name !== "string"
    )
      return false;
    seen.add(item.id);
    return true;
  });
}
