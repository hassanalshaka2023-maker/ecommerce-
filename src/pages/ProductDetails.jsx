import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { api } from "../api";
import {
  ErrorNotice,
  Loading,
  money,
  ProductImage,
  Stock,
} from "../components";
import { useStore } from "../context";
import { useResource } from "../hooks";

export default function ProductDetails() {
  const { id } = useParams();
  const result = useResource((signal) => api.product(id, signal), [id]);
  const { addToCart } = useStore();
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const product = result.data;
  async function add(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await addToCart(product, quantity);
    } catch (error) {
      setError(error.message);
      result.reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="detail-page">
      <Link className="back-link" to="/">
        <ArrowLeft size={16} /> Back to the collection
      </Link>
      <ErrorNotice message={result.error} onRetry={result.reload} />
      {result.loading ? (
        <Loading>Loading object</Loading>
      ) : (
        product && (
          <div className="product-modal detail-layout">
            <div className="modal-image">
              <ProductImage product={product} />
            </div>
            <div className="modal-copy">
              <p className="eyebrow">{product.category}</p>
              <h1>{product.name}</h1>
              <p className="price">{money(product.price)}</p>
              <p className="description">
                {product.description ||
                  "An object selected for everyday living."}
              </p>
              <Stock product={product} />
              {product.stock === null && (
                <button className="text-link" onClick={result.reload}>
                  Check availability again
                </button>
              )}
              <form onSubmit={add}>
                <label className="quantity-label">
                  Quantity
                  <input
                    aria-label="Quantity"
                    type="number"
                    min={1}
                    step={1}
                    max={product.stock || 1}
                    value={quantity}
                    onChange={(event) =>
                      setQuantity(Number(event.target.value))
                    }
                    required
                  />
                </label>
                <ErrorNotice message={error} />
                <button
                  className="dark-button wide"
                  disabled={
                    busy || product.stock === null || product.stock <= 0
                  }
                >
                  {busy
                    ? "Checking stock…"
                    : product.stock === 0
                      ? "Out of stock"
                      : product.stock === null
                        ? "Temporarily unavailable"
                        : "Add to bag"}
                  <ArrowRight size={17} />
                </button>
              </form>
            </div>
          </div>
        )
      )}
    </main>
  );
}
