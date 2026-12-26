import { browserApi } from "../shared/browserApi.js";
import { startBackground } from "./background.js";

startBackground(browserApi());
