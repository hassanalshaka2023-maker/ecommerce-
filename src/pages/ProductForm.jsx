import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { api } from "../api";
import { ErrorNotice } from "../components";

export default function ProductForm({ product, onSaved, onCancel }) {
  const [form, setForm] = useState({
    name: product?.name || "",
    description: product?.description || "",
    price: product?.price || "",
    category: product?.category || "",
    quantity: product ? (product.stock ?? "") : "10",
    image: null,
  });
  const [savedProduct, setSavedProduct] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = (name) => ({
    value: form[name],
    onChange: (event) =>
      setForm((value) => ({ ...value, [name]: event.target.value })),
  });
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    let saved = savedProduct;
    try {
      if (!saved) {
        if (
          form.image &&
          (!["image/jpeg", "image/png", "image/webp"].includes(
            form.image.type,
          ) ||
            form.image.size > 5 * 1024 * 1024)
        )
          throw new Error("Choose a JPEG, PNG or WEBP image up to 5 MB.");
        const changes = {
          name: form.name.trim(),
          description: form.description.trim(),
          price: form.price,
          category: form.category.trim(),
        };
        if (product) saved = await api.updateProduct(product.id, changes);
        else {
          const body = new FormData();
          Object.entries(changes).forEach(([key, value]) =>
            body.append(key, value),
          );
          if (form.image) body.append("image", form.image);
          saved = await api.createProduct(body);
        }
        setSavedProduct(saved);
      }
      if (
        form.quantity !== "" &&
        (!product || Number(form.quantity) !== product.stock)
      )
        await api.setStock(saved.id, Number(form.quantity));
      onSaved(saved);
    } catch (error) {
      setError(
        saved
          ? `Product saved. Stock was not updated: ${error.message} Retry below; the product will not be created again.`
          : error.message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="product-form" onSubmit={save}>
      <fieldset disabled={busy || !!savedProduct} className="product-fields">
        <label>
          Product name
          <input required minLength={1} maxLength={150} {...field("name")} />
        </label>
        <label>
          Price
          <input
            required
            type="number"
            step="0.01"
            min="0"
            {...field("price")}
          />
        </label>
        <label>
          Category
          <input required minLength={1} maxLength={60} {...field("category")} />
        </label>
        <label className="full-field">
          Description
          <textarea {...field("description")} />
        </label>
        {!product && (
          <label className="file-field full-field">
            Product image
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) =>
                setForm((value) => ({
                  ...value,
                  image: event.target.files[0] || null,
                }))
              }
            />
            <small>JPEG, PNG or WEBP, up to 5 MB.</small>
          </label>
        )}
      </fieldset>
      <label className="full-field">
        {product ? "Available stock (leave blank to keep)" : "Initial quantity"}
        <input
          required={!product}
          type="number"
          step={1}
          min={0}
          max={2147483647}
          disabled={busy}
          {...field("quantity")}
        />
      </label>
      {savedProduct && (
        <p className="form-hint full-field">
          Product details are saved. Complete the stock update, or close this
          form and use Edit later.
        </p>
      )}
      <div className="full-field">
        <ErrorNotice message={error} />
      </div>
      <div className="form-actions">
        <button type="button" disabled={busy} onClick={onCancel}>
          {savedProduct ? "Close" : "Cancel"}
        </button>
        <button className="dark-button" disabled={busy}>
          {busy
            ? "Saving…"
            : savedProduct
              ? "Retry stock update"
              : product
                ? "Save changes"
                : "Create product"}
          <ArrowRight size={17} />
        </button>
      </div>
    </form>
  );
}
