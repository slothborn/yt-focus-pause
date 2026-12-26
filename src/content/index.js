import { browserApi } from "../shared/browserApi.js";
import { attachYouTube } from "./youtubeAdapter.js";

const api = browserApi();
const adapter = attachYouTube(window, (state) => {
  api.runtime.sendMessage({ type: "video-toolbar", ...state }).catch((error) => {
    console.warn("YT Focus Pause could not update the tab indicator", error);
  });
}, api.isActiveTab);
api.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === "get-video-preference") {
    respond(adapter.videoPreference());
  }
  if (message?.type === "set-video-preference") {
    respond(adapter.videoPreference(message));
  }
});
api.watchSettings(adapter.setSettings, (error) => {
  console.warn("YT Focus Pause could not load preferences", error);
});
