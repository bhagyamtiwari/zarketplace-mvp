// Whether the phone wall is up for the account in this session.
//
// In its own module rather than exported from PhoneCapturePrompt, for two
// reasons. A file that exports both a component and a hook loses React Fast
// Refresh, so every edit to the prompt would reload the whole page. And the
// condition is subtle enough (see below) that two copies of it is how one of
// them drifts, which matters because anything else wanting the screen has to
// stand down while this is up: the wall has no "later", so a second dialog
// over it is a dead end.
import { useAuth } from './auth';

export function usePhoneGateOpen(): boolean {
  // user.phone is auth.users.phone: set only by a verified code, and the one
  // column phone login looks up. profile.phone is the app's own copy and may
  // hold an unverified number from signup, which is why it cannot be the test.
  //
  // profile === null means "not loaded yet", not "nothing on file": acting on
  // it during that window would flash the wall at every user on every load.
  const { user, profile } = useAuth();
  return !!user && !!profile && !user.phone;
}
