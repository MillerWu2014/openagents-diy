import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./app";
import { I18nProvider } from "../minimal/i18n";
const root = document.getElementById("root");
if (!root) throw new Error("Missing desktop root");
createRoot(root).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>,
);
