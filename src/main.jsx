import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { StoreProvider } from "./context";
import { RealtimeProvider } from "./realtime";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <StoreProvider>
      <RealtimeProvider>
        <App />
      </RealtimeProvider>
    </StoreProvider>
  </BrowserRouter>,
);
