import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { installApiAuth } from "./lib/pinStorage";
import "./styles/global.css";

// Anexa X-Arena-Pin em todas as chamadas /api (antes de qualquer fetch da aplicação).
installApiAuth();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
