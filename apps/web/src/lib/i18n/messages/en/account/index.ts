// The account texts (`t("account.…")`), in parts of neighbouring sections; this index puts them together in the
// English key order, which every language's folder repeats. The person's own account page.
import profile from "./profile";
import settings from "./settings";

export default { ...profile, ...settings };
