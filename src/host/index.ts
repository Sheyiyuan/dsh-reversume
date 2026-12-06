import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ReversumeHostServices } from "../shared/api-types.js";
import { WorkspaceStore, resolveDefaultWorkspaceDir } from "./store.js";
import { TypstEngine } from "./typst-engine.js";
import { DocumentImporter, extractJDKeywords } from "./importer.js";
import { registerReversumeRoutes } from "./routes.js";
import { registerReversumeTools } from "./tools.js";
import { registerReversumeSkills } from "./skills.js";
import { registerReversumePresets } from "./preset.js";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT =
  path.basename(THIS_DIR) === "lib"
    ? path.resolve(THIS_DIR, "..")
    : path.resolve(THIS_DIR, "..", "..");

export function createReversumeServices(packageRoot = PACKAGE_ROOT): ReversumeHostServices {
  const resolvedRoot = path.resolve(packageRoot);
  const typstEngine = new TypstEngine(resolvedRoot);
  const importer = new DocumentImporter();
  const storeCache = new Map<string, WorkspaceStore>();

  return {
    packageRoot: resolvedRoot,
    typstEngine,
    importer,
    extractJDKeywords,
    resolveWorkspace(cwd?: string): WorkspaceStore {
      const wsDir = resolveDefaultWorkspaceDir(cwd);
      let store = storeCache.get(wsDir);
      if (!store) {
        store = new WorkspaceStore(wsDir, resolvedRoot);
        storeCache.set(wsDir, store);
      }
      return store;
    },
  };
}

export const name = "dsh-reversume";

export function apply(ctx: any): void {
  const services = createReversumeServices(PACKAGE_ROOT);
  const disposers: Array<() => void | Promise<void>> = [];

  const bindOptionalService = (
    serviceName: string,
    mountFn: (targetCtx: any) => () => void,
    label: string,
  ) => {
    if (typeof ctx?.inject === "function") {
      ctx.inject([serviceName], (subCtx: any) => {
        const dispose = mountFn(subCtx);
        if (typeof subCtx?.effect === "function") {
          subCtx.effect(() => dispose, label);
        } else {
          disposers.push(dispose);
        }
      });
      return;
    }
    const direct =
      typeof ctx?.get === "function" ? ctx.get(serviceName) : ctx?.[serviceName];
    if (direct) {
      const dispose = mountFn(ctx);
      disposers.push(dispose);
      if (typeof ctx?.effect === "function") {
        ctx.effect(() => dispose, label);
      }
    }
  };

  bindOptionalService(
    "webServer",
    (subCtx) => registerReversumeRoutes(subCtx, services),
    "dsh-reversume.routes",
  );

  bindOptionalService(
    "tools",
    (subCtx) => registerReversumeTools(subCtx, services),
    "dsh-reversume.tools",
  );

  bindOptionalService(
    "skills",
    (subCtx) => registerReversumeSkills(subCtx, PACKAGE_ROOT),
    "dsh-reversume.skills",
  );

  if (typeof ctx?.inject === "function") {
    ctx.inject(["agentPresets"], async (subCtx: any) => {
      try {
        const unregister = await registerReversumePresets(subCtx, services);
        return () => unregister();
      } catch (err) {
        const logger = subCtx?.logger ?? ctx?.logger;
        if (typeof logger?.warn === "function") {
          logger.warn("dsh-reversume: failed to register specialist agent presets", err);
        }
        throw err;
      }
    });
  } else {
    void registerReversumePresets(ctx, services).then(
      (unregister) => {
        disposers.push(unregister);
        if (typeof ctx?.effect === "function") {
          try {
            ctx.effect(() => unregister, "dsh-reversume.presets");
          } catch {
            /* ignore mock context without active fiber */
          }
        }
      },
      (err) => {
        if (typeof ctx?.logger?.warn === "function") {
          ctx.logger.warn("dsh-reversume: failed to register specialist agent presets", err);
        }
      },
    );
  }
}

export {
  WorkspaceStore,
  resolveDefaultWorkspaceDir,
  TypstEngine,
  DocumentImporter,
  extractJDKeywords,
  registerReversumeRoutes,
  registerReversumeTools,
  registerReversumeSkills,
  registerReversumePresets,
};

export default {
  name,
  apply,
};
