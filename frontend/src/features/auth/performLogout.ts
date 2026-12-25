import { useAuthStore } from "@/store/auth.store";
import { sendLogout, setLogoutPending } from "@/utils/api/pendingLogout";

/**
 * The one way to log out, for the learner header and the admin menu.
 *
 * This browser is signed out at once, whatever the server says. If the server
 * cannot be reached, the logout stays pending and `PendingLogoutNotice` warns.
 */
export async function performLogout(): Promise<void> {
  const { user, clear } = useAuthStore.getState();
  if (user?.is_guest) {
    clear(); // guests have no server session
    return;
  }
  // Stored before the request, so closing the tab now does not lose it.
  setLogoutPending(true);
  clear();
  await sendLogout();
}
