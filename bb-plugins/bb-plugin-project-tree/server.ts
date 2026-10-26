import type { BbPluginApi } from "@get-bb/plugin-sdk";

// The manifest requires a server entry. The tree tab reads the workspace with
// the browser SDK, so the server has no work to do.
export default function plugin(_bb: BbPluginApi) {}
