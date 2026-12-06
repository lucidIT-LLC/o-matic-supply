#!/usr/bin/env node
import { createConnectorServer } from "./lib/mcp-connector.mjs";
import { options } from "./lib/wordpress-options.mjs";

createConnectorServer(options);
