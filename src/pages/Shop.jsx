import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Plus, Search, Sparkles } from "lucide-react";
import { api } from "../api";
import {
  ErrorNotice,
  fallbackImages,
  Loading,
  money,
  Pagination,
  ProductImage,
} from "../components";
import { useStore } from "../context";
import { useDebounced, useResource } from "../hooks";

function ProductCard({ product, index }) {
  const { addToCart } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    setBusy(true);
    setError("");
    try {
      await addToCart(product);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="product-card">
      <Link className="product-image" to={`/products/${product.id}`}>
        <ProductImage product={product} index={index} />
        <span className="view-label">
          View object <ArrowRight size={13} />
        </span>
      </Link>
      <div className="product-info">
        <div>
          <p className="category">{product.category}</p>
          <h3>
            <Link to={`/products/${product.id}`}>{product.name}</Link>
          </h3>
        </div>
        <strong>{money(product.price)}</strong>
      </div>
      <button className="add-line" disabled={busy} onClick={add}>
        {busy ? "Checking stock…" : "Add to bag"}
        <Plus size={16} />
      </button>
      <ErrorNotice message={error} />
    </article>
  );
}

export default function Shop() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get("page")) || 1);
  const category = params.get("category") || "";
  const query = params.get("q") || "";
  const q = useDebounced(query);
  const result = useResource(
    (signal) => api.products({ page, category, q }, signal),
    [page, category, q],
  );
  const categories = useResource(api.categories);
  function filter(key, value) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        if (key !== "page") next.delete("page");
        return next;
      },
      { replace: key !== "page" },
    );
  }
  return (
    <main>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">
            <Sparkles size={14} /> Object studies / 01
          </p>
          <h1>
            Good things,
            <br />
            <em>well made.</em>
          </h1>
          <p className="hero-text">
            Everyday objects with a quieter point of view. Designed to last,
            chosen to be lived with.
          </p>
          <a className="dark-button" href="#collection">
            Explore the collection <ArrowRight size={17} />
          </a>
        </div>
        <div className="hero-art">
          <div className="art-card">
            <img
              src={fallbackImages[3]}
              alt="A considered everyday timepiece"
            />
            <span>
              THE EVERYDAY EDIT
              <br />
              <small>OBJECTS FOR SLOWER DAYS</small>
            </span>
          </div>
          <div className="stamp">
            FF
            <br />
            <small>EST. 2024</small>
          </div>
        </div>
      </section>
      <section className="collection" id="collection">
        <div className="section-head">
          <div>
            <p className="eyebrow">The current edit</p>
            <h2>
              Things worth
              <br />
              <em>keeping around.</em>
            </h2>
          </div>
          <div className="controls">
            <label className="search-wrap">
              <Search size={16} />
              <input
                className="search-input"
                aria-label="Search products"
                placeholder="Search the collection"
                maxLength={100}
                value={query}
                onChange={(event) => filter("q", event.target.value)}
              />
            </label>
            <select
              aria-label="Category"
              value={category}
              onChange={(event) => filter("category", event.target.value)}
            >
              <option value="">All categories</option>
              {[
                ...new Set(
                  [...(categories.data || []), category].filter(Boolean),
                ),
              ].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
        </div>
        <ErrorNotice message={categories.error} onRetry={categories.reload} />
        <ErrorNotice message={result.error} onRetry={result.reload} />
        {result.loading ? (
          <Loading>Loading the collection</Loading>
        ) : (
          <>
            <div className="product-grid">
              {result.data?.items.map((product, index) => (
                <ProductCard key={product.id} product={product} index={index} />
              ))}
            </div>
            {!result.data?.items.length && !result.error && (
              <div className="empty">
                {query || category
                  ? "No objects match your filters."
                  : "The collection is coming soon."}
                {(query || category) && (
                  <button className="text-link" onClick={() => setParams({})}>
                    Clear filters
                  </button>
                )}
              </div>
            )}
            <Pagination
              data={result.data}
              noun="objects"
              onPage={(value) => filter("page", String(value))}
            />
          </>
        )}
      </section>
    </main>
  );
}
