import { browserApi } from "../shared/browserApi.js";
import { mountPopup } from "./popup.js";

const api = browserApi();
document.documentElement.lang = api.message("language");
for (const element of document.querySelectorAll("[data-message]")) {
  element.textContent = api.message(element.dataset.message);
}
mountPopup(document, api);
