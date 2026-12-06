importScripts("common.js");

const MENU_ID = "svd-download";

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: "Download video (best quality)",
    contexts: ["page", "link", "video"]
  });
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  const target = info.linkUrl || (isWebUrl(info.srcUrl) && !info.srcUrl.startsWith("blob:") ? info.pageUrl : null) || info.pageUrl || (tab && tab.url);
  if (!isWebUrl(target)) return;
  const server = await getServer();
  chrome.downloads.download({ url: downloadUrl(server, target, "best") });
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Preparing your video",
    message: "The download will start in a few seconds. Long or HD videos take longer."
  });
});
