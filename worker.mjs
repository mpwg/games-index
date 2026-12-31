// SPDX-License-Identifier: AGPL-3.0-or-later
import { respond } from "./router.mjs";
import { readCatalog } from "./scripts/catalog.mjs";
import template from "./index.html";

export default {
  fetch(request, env) {
    return respond(request, template, () => readCatalog(env.CATALOG, caches.default));
  },
};
