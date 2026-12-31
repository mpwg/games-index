// SPDX-License-Identifier: AGPL-3.0-or-later
import { respond } from "./router.mjs";
import template from "./index.html";

export default {
  fetch(request) {
    return respond(request, template);
  },
};
