import { createNavigationContainerRef } from "@react-navigation/native";

// Shared ref so code outside of a screen component (e.g. the notification
// toast) can still navigate, by reaching into the NavigationContainer below.
export const navigationRef = createNavigationContainerRef();

// Navigates to a screen that may be nested inside the tab navigator, e.g.
// navigate("Direct Messages", { screen: "Chat", params: { mode: "dm", friendId } }).
export function navigate(name, params) {
    if (navigationRef.isReady()) {
        navigationRef.navigate(name, params);
    }
}
