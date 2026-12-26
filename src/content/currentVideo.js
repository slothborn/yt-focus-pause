// YouTube reuses the same <video> for different playlist items and can
// replace the element without changing the item. Identify both separately.
export function currentVideo(page) {
  const { pathname, search } = page.location;
  const route = pathname.match(/^\/(shorts|live)\/([^/]+)/);
  let videoId = route?.[2];
  if (pathname === "/watch") {
    videoId = new URLSearchParams(search).get("v");
  }
  if (!videoId) {
    return null;
  }

  let player = "#movie_player";
  if (route?.[1] === "shorts") {
    player = "ytd-reel-video-renderer[is-active]";
  }
  const video = page.document.querySelector(`${player} video.html5-main-video`);
  return { videoId, video };
}
