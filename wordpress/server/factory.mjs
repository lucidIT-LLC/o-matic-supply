#!/usr/bin/env node
import { createConnectorServer } from "./lib/mcp-connector.mjs";
import { options as wordpress } from "./lib/wordpress-options.mjs";
import { options as elementor } from "./lib/elementor-options.mjs";

createConnectorServer([wordpress, elementor]);
