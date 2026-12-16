import { z } from "zod";

// Disable Zod's Function constructor probe before any SDK schema runs.
z.config({ jitless: true });
