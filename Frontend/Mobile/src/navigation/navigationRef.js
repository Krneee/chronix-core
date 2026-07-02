import { createNavigationContainerRef } from "@react-navigation/native";

// Shared ref so code outside of a screen component (e.g. the notification
// toast) can still navigate, by reaching into the NavigationContainer below.
export const navigationRef = createNavigationContainerRef();

// Navigates to a screen that may be nested inside the tab navigator, e.g.
// navigate("Direct Messages", { screen: "Chat", params: { mode: "dm", friendId } }).
//
// Bug this works around: if the target tab's stack navigator hasn't been
// mounted yet in this session (e.g. the notification toast is tapped while
// sitting on a different tab), React Navigation initializes that stack with
// ONLY the requested nested screen ("Chat") instead of its configured
// initialRouteName ("...List") underneath it. With Chat as the sole/first
// entry there's no back button (stack index 0) and our tab bar hides itself
// for "fullscreen" routes like Chat — so the user gets stuck with no way
// out. Navigating to the bare tab name first forces that stack to mount
// normally (list screen included), so the follow-up nested navigate pushes
// Chat on top of it instead of replacing it.
export function navigate(name, params) {
    if (!navigationRef.isReady()) return;
    if (params?.screen) {
        navigationRef.navigate(name);
    }
    navigationRef.navigate(name, params);
}
