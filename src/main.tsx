import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ManorApp } from "./ManorApp";
import "./ui/styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ManorApp />
  </StrictMode>,
);
