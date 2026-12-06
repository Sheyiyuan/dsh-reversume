/**
 * Reversume Studio v2 Flat Design Stylesheet.
 * Consumes authentic DSH `--dsw-alias-*` and `--dsw-specific-*` CSS tokens from
 * `@deepseek-ai/dsh-client-ui-theme`, with exact DSH Light & Dark fallbacks for
 * standalone verification harnesses. Strictly flat aesthetic: crisp 1px hairlines,
 * tonal layer elevation, zero gradients, zero skeuomorphic button/card shadows.
 */
export const STUDIO_CSS = String.raw`
:where(.rvs-root,.rvs-portal){
  --rvs-bg:var(--dsw-alias-bg-base,#ffffff);
  --rvs-rail:var(--dsw-specific-sidebar-fill,#f9fafb);
  --rvs-platform:var(--dsw-alias-bg-module-platform,#f5f6f7);
  --rvs-preview-well:var(--dsw-alias-bg-document-preview,#ebeef2);
  --rvs-l1:var(--dsw-alias-bg-layer-1,#ffffff);
  --rvs-l2:var(--dsw-alias-bg-layer-2,#f5f6f7);
  --rvs-l3:var(--dsw-alias-bg-layer-3,#ebeef2);
  --rvs-input-bg:var(--dsw-specific-input-major,var(--rvs-l1));
  --rvs-b1:var(--dsw-alias-border-l1,#0000000a);
  --rvs-b2:var(--dsw-alias-border-l2,#0000001a);
  --rvs-b3:var(--dsw-alias-border-l3,#0000001f);
  --rvs-b4:var(--dsw-alias-border-l4,#00000029);
  --rvs-fg:var(--dsw-alias-label-primary,#0f1115);
  --rvs-fg2:var(--dsw-alias-label-secondary,#61666b);
  --rvs-fg3:var(--dsw-alias-label-tertiary,#81858c);
  --rvs-fg4:var(--dsw-alias-label-caption,#adb2b8);
  --rvs-hover:var(--dsw-alias-interactive-bg-hover,#2631480f);
  --rvs-active:var(--dsw-alias-interactive-bg-active,#2631481a);
  --rvs-brand:var(--dsw-alias-state-business-primary,#4176e6);
  --rvs-brand-bg:var(--dsw-alias-state-business-tertiary,#e4edfd);
  --rvs-primary-fill:var(--dsw-alias-button-info-fill,var(--rvs-brand));
  --rvs-primary-hover:var(--dsw-alias-button-info-hover,#2563eb);
  --rvs-ink-fill:var(--dsw-alias-button-primary-fill,#0f1115);
  --rvs-ink-fg:var(--dsw-alias-label-primary-foreground,#ffffff);
  --rvs-ok:var(--dsw-alias-state-success-primary,#16a34a);
  --rvs-warn:var(--dsw-alias-state-warn-label,#dd8629);
  --rvs-err:var(--dsw-alias-state-error-primary,#ec1313);
  --rvs-focus:var(--dsw-focus-ring-color,var(--rvs-brand));
  --rvs-mask:var(--dsw-alias-bg-mask-1,#0000003d);
  --rvs-r-xs:var(--dsw-radius-xs,4px);
  --rvs-r-sm:6px;
  --rvs-r-md:var(--dsw-radius-sm,8px);
  --rvs-r-lg:var(--dsw-radius-md,12px);
  --rvs-font:var(--dsw-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif);
  --rvs-mono:var(--ds-font-family-code,"SF Mono","JetBrains Mono","Fira Code",Consolas,Menlo,monospace);
  --rvs-brand-soft:color-mix(in srgb,var(--rvs-brand) 11%,transparent);
  --rvs-ok-soft:color-mix(in srgb,var(--rvs-ok) 12%,transparent);
  --rvs-warn-soft:color-mix(in srgb,var(--rvs-warn) 13%,transparent);
  --rvs-err-soft:color-mix(in srgb,var(--rvs-err) 11%,transparent);
  font-family:var(--rvs-font);
  font-size:12.5px;
  line-height:1.5;
  color:var(--rvs-fg);
  box-sizing:border-box;
  -webkit-font-smoothing:antialiased;
}

:where(body[data-ds-dark-theme],[data-ds-dark-theme]) :where(.rvs-root,.rvs-portal){
  --rvs-bg:var(--dsw-alias-bg-base,#151517);
  --rvs-rail:var(--dsw-specific-sidebar-fill,#1b1b1c);
  --rvs-platform:var(--dsw-alias-bg-layer-2,#2c2c2e);
  --rvs-preview-well:var(--dsw-alias-bg-document-preview,#121316);
  --rvs-l1:var(--dsw-alias-bg-layer-1,#232324);
  --rvs-l2:var(--dsw-alias-bg-layer-2,#2c2c2e);
  --rvs-l3:var(--dsw-alias-bg-layer-3,#353638);
  --rvs-input-bg:var(--dsw-specific-input-major,#2c2c2e);
  --rvs-b1:var(--dsw-alias-border-l1,#ffffff0f);
  --rvs-b2:var(--dsw-alias-border-l2,#ffffff1f);
  --rvs-b3:var(--dsw-alias-border-l3,#ffffff29);
  --rvs-b4:var(--dsw-alias-border-l4,#ffffff33);
  --rvs-fg:var(--dsw-alias-label-primary,#f9fafb);
  --rvs-fg2:var(--dsw-alias-label-secondary,#cfd3d6);
  --rvs-fg3:var(--dsw-alias-label-tertiary,#adb2b8);
  --rvs-fg4:var(--dsw-alias-label-caption,#81858c);
  --rvs-hover:var(--dsw-alias-interactive-bg-hover,#ffffff14);
  --rvs-active:var(--dsw-alias-interactive-bg-active,#ffffff24);
  --rvs-brand:var(--dsw-alias-state-business-primary,#7aaaff);
  --rvs-brand-bg:var(--dsw-alias-state-business-tertiary,#283142);
  --rvs-primary-fill:#4176e6;
  --rvs-primary-hover:#5686fe;
  --rvs-ink-fill:var(--dsw-alias-button-primary-fill,#f9fafb);
  --rvs-ink-fg:var(--dsw-alias-label-primary-foreground,#0f1115);
  --rvs-ok:var(--dsw-alias-state-success-secondary,#4ed17e);
  --rvs-warn:var(--dsw-alias-state-warn-secondary,#f7ad31);
  --rvs-err:var(--dsw-alias-state-error-primary,#f25a5a);
  --rvs-mask:var(--dsw-alias-bg-mask-1,#00000080);
}

.rvs-root *,.rvs-root *::before,.rvs-root *::after,
.rvs-portal *,.rvs-portal *::before,.rvs-portal *::after{box-sizing:border-box}
:where(.rvs-root,.rvs-portal) :where(button,input,textarea,select){font:inherit;color:inherit}
.rvs-icon{flex:none;display:block}
.rvs-rot{transform:rotate(-90deg)}
.rvs-req{color:var(--rvs-err);font-weight:700}

/* ------------------------------------------------------------ studio shell */
.rvs-root{
  position:relative;display:flex;flex-direction:column;height:100%;width:100%;
  min-width:0;min-height:0;overflow:hidden;background:var(--rvs-bg);
}

.rvs-header{
  flex:none;min-height:44px;padding:0 12px;
  display:flex;align-items:center;gap:8px;min-width:0;
  background:var(--rvs-rail);border-bottom:1px solid var(--rvs-b2);
  container-type:inline-size;
}
.rvs-header-ver-select{
  width:auto;min-width:0;flex:0 1 200px;max-width:200px;height:26px;
}
@container (max-width: 1080px){
  .rvs-brand-tag{display:none}
  .rvs-ws-chip{max-width:120px}
  .rvs-header-ver-select{max-width:150px}
}
@container (max-width: 960px){
  .rvs-hdr-label{display:none}
  .rvs-ws-chip{max-width:96px}
  .rvs-header-ver-select{max-width:128px}
}
@container (max-width: 780px){
  .rvs-ws-chip{display:none}
  .rvs-hdr-copilot-label{display:none}
}
.rvs-brand{display:flex;align-items:center;gap:8px;min-width:0;flex:none}
.rvs-brand-mark{
  width:24px;height:24px;border-radius:var(--rvs-r-sm);
  display:grid;place-items:center;color:var(--rvs-brand);
  background:var(--rvs-brand-soft);border:1px solid color-mix(in srgb,var(--rvs-brand) 24%,transparent);
}
.rvs-brand-title{font-size:13.5px;font-weight:600;letter-spacing:.01em;white-space:nowrap}
.rvs-brand-tag{
  font-size:10.5px;color:var(--rvs-fg3);padding:1px 6px;border-radius:var(--rvs-r-xs);
  border:1px solid var(--rvs-b2);background:var(--rvs-l1);white-space:nowrap;
}
.rvs-vdiv{width:1px;height:16px;background:var(--rvs-b2);flex:none;margin:0 2px}
.rvs-spacer{flex:1;min-width:0}

.rvs-ws-chip{
  display:inline-flex;align-items:center;gap:5px;max-width:170px;min-width:0;flex:0 1 auto;height:26px;padding:0 8px;
  border-radius:var(--rvs-r-sm);background:var(--rvs-l1);border:1px solid var(--rvs-b2);
  color:var(--rvs-fg2);font-size:11.5px;white-space:nowrap;overflow:hidden;
}
.rvs-ws-chip span{overflow:hidden;text-overflow:ellipsis}
.rvs-ws-chip.is-fallback{color:var(--rvs-warn);border-color:color-mix(in srgb,var(--rvs-warn) 35%,transparent);background:var(--rvs-warn-soft)}

/* Deferred first-JD guidance banner */
.rvs-deferred-banner{
  flex:none;display:flex;align-items:center;gap:8px;padding:6px 12px;
  background:var(--rvs-brand-soft);border-bottom:1px solid color-mix(in srgb,var(--rvs-brand) 28%,var(--rvs-b2));
  color:var(--rvs-fg);font-size:12px;
}
.rvs-deferred-banner>.rvs-icon{color:var(--rvs-brand)}
.rvs-deferred-banner-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* Outer row: Left/Center area + Right Docked Copilot Sidebar */
.rvs-main-row{
  flex:1;min-height:0;min-width:0;display:flex;flex-direction:row;overflow:hidden;
}
.rvs-center-host{
  flex:1 1 auto;min-width:0;min-height:0;height:100%;display:flex;flex-direction:column;overflow:hidden;
}

/* Main Studio body: Left 48px Rail + Workspace + Full-Height Paper Preview */
.rvs-studio-body{
  flex:1;min-height:0;min-width:0;display:flex;flex-direction:row;overflow:hidden;
}

.rvs-rail{
  flex:none;width:48px;height:100%;padding:8px 4px;
  display:flex;flex-direction:column;align-items:center;gap:4px;
  background:var(--rvs-rail);border-right:1px solid var(--rvs-b2);
}
.rvs-rail-btn{
  position:relative;width:40px;padding:6px 2px 5px;border:1px solid transparent;
  border-radius:var(--rvs-r-md);background:transparent;color:var(--rvs-fg3);
  cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:3px;
  font-size:9.5px;line-height:1.15;transition:background .12s,color .12s,border-color .12s;
}
.rvs-rail-btn:hover{background:var(--rvs-hover);color:var(--rvs-fg)}
.rvs-rail-btn.is-active{
  background:var(--rvs-l1);color:var(--rvs-brand);font-weight:600;
  border-color:var(--rvs-b2);
}
.rvs-rail-badge{
  position:absolute;top:2px;right:2px;min-width:13px;height:13px;padding:0 3px;
  border-radius:999px;background:var(--rvs-brand-soft);color:var(--rvs-brand);
  font-size:9px;font-weight:600;font-family:var(--rvs-mono);display:grid;place-items:center;
}

.rvs-work-col{
  flex:0.92 1 380px;min-width:280px;min-height:0;height:100%;
  display:flex;flex-direction:column;background:var(--rvs-bg);
  border-right:1px solid var(--rvs-b2);
  container-type:inline-size;
}
@container (max-width: 540px){
  .rvs-hide-narrow{display:none !important}
}
@container (max-width: 420px){
  .rvs-entry-top{grid-template-columns:repeat(2,minmax(0,1fr))}
  .rvs-entry-top>:first-child{grid-column:1 / -1}
  .rvs-entry-bottom{grid-template-columns:repeat(2,minmax(0,1fr))}
}
.rvs-work-col.is-solo{border-right:0;flex-basis:100%}

.rvs-preview-col{
  flex:1.08 1 440px;min-width:300px;min-height:0;height:100%;
  display:flex;flex-direction:column;background:var(--rvs-preview-well);
  container-type:inline-size;
}
@container (max-width: 360px){
  .rvs-fillbar{display:none}
}
.rvs-preview-col.is-solo{flex-basis:100%}

@media (max-width: 780px){
  .rvs-studio-body{flex-direction:column}
  .rvs-rail{
    width:100%;height:40px;padding:4px 8px;flex-direction:row;
    border-right:0;border-bottom:1px solid var(--rvs-b2);
  }
  .rvs-rail-btn{width:auto;height:30px;padding:0 10px;flex-direction:row;gap:6px;font-size:12px}
  .rvs-rail-badge{position:static}
  .rvs-work-col{border-right:0;border-bottom:1px solid var(--rvs-b2);flex:1 1 50%}
  .rvs-preview-col{min-width:0;flex:1 1 50%}
}

/* ------------------------------------------------------- flat UI controls */
.rvs-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:5px;
  height:28px;padding:0 10px;border-radius:var(--rvs-r-sm);
  border:1px solid var(--rvs-b2);background:var(--rvs-l1);color:var(--rvs-fg);
  cursor:pointer;font-size:12px;font-weight:500;white-space:nowrap;
  transition:background .12s,border-color .12s,color .12s,opacity .12s;
}
.rvs-btn:hover:not(:disabled){background:var(--rvs-hover);border-color:var(--rvs-b3)}
.rvs-btn:disabled{opacity:.45;cursor:not-allowed}
.rvs-btn-primary{
  background:var(--rvs-primary-fill);border-color:var(--rvs-primary-fill);color:#ffffff !important;
}
.rvs-btn-primary:hover:not(:disabled){
  background:var(--rvs-primary-hover);border-color:var(--rvs-primary-hover);
}
.rvs-btn-ink{
  background:var(--rvs-ink-fill);border-color:var(--rvs-ink-fill);color:var(--rvs-ink-fg) !important;
}
.rvs-btn-ink:hover:not(:disabled){opacity:.88}
.rvs-btn-ghost{border-color:transparent;background:transparent;color:var(--rvs-fg2)}
.rvs-btn-ghost:hover:not(:disabled){background:var(--rvs-hover);border-color:transparent;color:var(--rvs-fg)}
.rvs-btn-active{background:var(--rvs-brand-soft);border-color:color-mix(in srgb,var(--rvs-brand) 42%,transparent);color:var(--rvs-brand)}
.rvs-btn-danger{color:var(--rvs-err) !important;border-color:color-mix(in srgb,var(--rvs-err) 30%,transparent)}
.rvs-btn-danger:hover:not(:disabled){background:var(--rvs-err-soft);border-color:var(--rvs-err)}
.rvs-btn-sm{height:24px;padding:0 8px;font-size:11.5px}

.rvs-icon-btn{
  display:inline-grid;place-items:center;width:28px;height:28px;
  border:1px solid transparent;border-radius:var(--rvs-r-sm);
  background:transparent;color:var(--rvs-fg2);cursor:pointer;flex:none;
  transition:background .12s,color .12s,border-color .12s;
}
.rvs-icon-btn:hover:not(:disabled){background:var(--rvs-hover);color:var(--rvs-fg)}
.rvs-icon-btn.is-active{background:var(--rvs-brand-soft);color:var(--rvs-brand);border-color:color-mix(in srgb,var(--rvs-brand) 30%,transparent)}
.rvs-icon-btn:disabled{opacity:.35;cursor:not-allowed}
.rvs-icon-btn-sm{width:24px;height:24px}
.rvs-icon-btn.is-danger:hover:not(:disabled){color:var(--rvs-err);background:var(--rvs-err-soft)}

:where(.rvs-btn,.rvs-icon-btn,.rvs-seg-btn,.rvs-rail-btn,.rvs-chip):focus-visible{
  outline:2px solid var(--rvs-focus);outline-offset:1px;
}

.rvs-spin{animation:rvs-spin .85s linear infinite}
@keyframes rvs-spin{to{transform:rotate(360deg)}}

.rvs-input,.rvs-select,.rvs-textarea{
  width:100%;min-width:0;height:28px;padding:0 8px;
  border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);
  background:var(--rvs-input-bg);color:var(--rvs-fg);outline:none;font-size:12px;
  transition:border-color .12s;
}
.rvs-textarea{height:auto;min-height:56px;padding:6px 8px;resize:vertical;line-height:1.55}
.rvs-input:focus,.rvs-select:focus,.rvs-textarea:focus{border-color:var(--rvs-brand)}
.rvs-input::placeholder,.rvs-textarea::placeholder{color:var(--rvs-fg4)}
.rvs-select{
  -webkit-appearance:none;appearance:none;
  padding-right:26px;text-overflow:ellipsis;white-space:nowrap;overflow:hidden;cursor:pointer;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2361666b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat:no-repeat;background-position:right 8px center;background-size:12px 12px;
}
:where(body[data-ds-dark-theme],[data-ds-dark-theme]) :where(.rvs-root,.rvs-portal) .rvs-select{
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23adb2b8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
}
.rvs-label{display:flex;align-items:center;gap:4px;font-size:11px;font-weight:500;color:var(--rvs-fg2);margin-bottom:4px}
.rvs-field{display:flex;flex-direction:column;min-width:0}
.rvs-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.rvs-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.rvs-row{display:flex;align-items:center;gap:6px;min-width:0}
.rvs-row-wrap{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.rvs-muted{color:var(--rvs-fg3)}
.rvs-mono{font-family:var(--rvs-mono)}
.rvs-ellipsis{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.rvs-divider{height:1px;background:var(--rvs-b2);margin:8px 0}

/* Flat badges, chips, segmented controls (zero drop-shadow) */
.rvs-badge{
  display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 6px;
  border-radius:var(--rvs-r-xs);font-size:11px;font-weight:500;white-space:nowrap;
  background:var(--rvs-platform);color:var(--rvs-fg2);border:1px solid var(--rvs-b1);
}
.rvs-badge-ok{background:var(--rvs-ok-soft);color:var(--rvs-ok);border-color:color-mix(in srgb,var(--rvs-ok) 25%,transparent)}
.rvs-badge-warn{background:var(--rvs-warn-soft);color:var(--rvs-warn);border-color:color-mix(in srgb,var(--rvs-warn) 25%,transparent)}
.rvs-badge-err{background:var(--rvs-err-soft);color:var(--rvs-err);border-color:color-mix(in srgb,var(--rvs-err) 25%,transparent)}
.rvs-badge-brand{background:var(--rvs-brand-soft);color:var(--rvs-brand);border-color:color-mix(in srgb,var(--rvs-brand) 25%,transparent)}

.rvs-chip{
  display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 9px;
  border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);background:var(--rvs-l1);
  cursor:pointer;font-size:11.5px;color:var(--rvs-fg2);white-space:nowrap;transition:background .12s,border-color .12s,color .12s;
}
.rvs-chip:hover{background:var(--rvs-hover);color:var(--rvs-fg)}
.rvs-chip.is-active{
  background:var(--rvs-brand-soft);border-color:color-mix(in srgb,var(--rvs-brand) 45%,transparent);
  color:var(--rvs-brand);font-weight:600;
}
.rvs-chip-count{font-size:10.5px;font-family:var(--rvs-mono);opacity:.75}

.rvs-seg{
  display:inline-flex;padding:2px;border-radius:var(--rvs-r-sm);
  background:var(--rvs-platform);border:1px solid var(--rvs-b2);gap:2px;flex:none;
}
.rvs-seg-btn{
  display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;
  border:1px solid transparent;border-radius:var(--rvs-r-xs);background:transparent;
  cursor:pointer;font-size:11.5px;color:var(--rvs-fg3);white-space:nowrap;
}
.rvs-seg-btn:hover{color:var(--rvs-fg)}
.rvs-seg-btn.is-active{
  background:var(--rvs-l1);color:var(--rvs-fg);font-weight:600;border-color:var(--rvs-b2);
}
.rvs-seg-sm .rvs-seg-btn{height:20px;padding:0 6px;font-size:11px}

/* ----------------------------------------------------- sub-pane toolbars */
.rvs-pane{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column;overflow:hidden}
.rvs-scroll{overflow-y:auto;overflow-x:hidden;min-height:0}
.rvs-scroll::-webkit-scrollbar{width:5px;height:5px}
.rvs-scroll::-webkit-scrollbar-thumb{background:var(--dsw-alias-scrollbar-bg-l1,var(--rvs-b3));border-radius:3px}
.rvs-scroll::-webkit-scrollbar-thumb:hover{background:var(--dsw-alias-scrollbar-hover-l1,var(--rvs-b4))}

.rvs-subbar{
  flex:none;min-height:40px;padding:6px 10px;
  display:flex;align-items:center;gap:6px;row-gap:6px;flex-wrap:wrap;
  background:var(--rvs-l1);border-bottom:1px solid var(--rvs-b2);
  min-width:0;
}
.rvs-subbar.has-popover{overflow:visible}
.rvs-bar-group{
  display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;
}
.rvs-bar-end{
  margin-left:auto;
}

.rvs-ver-tag{
  font-family:var(--rvs-mono);font-size:11px;font-weight:600;padding:1px 6px;
  border-radius:var(--rvs-r-xs);background:var(--rvs-brand-soft);color:var(--rvs-brand);
  border:1px solid color-mix(in srgb,var(--rvs-brand) 25%,transparent);
}

.rvs-health{
  display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;
  border-radius:var(--rvs-r-xs);font-size:11px;font-weight:500;white-space:nowrap;border:1px solid var(--rvs-b2);
}
.rvs-health-dot{width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}
.rvs-health-ok{background:var(--rvs-ok-soft);color:var(--rvs-ok);border-color:color-mix(in srgb,var(--rvs-ok) 28%,transparent)}
.rvs-health-warn{background:var(--rvs-warn-soft);color:var(--rvs-warn);border-color:color-mix(in srgb,var(--rvs-warn) 28%,transparent)}
.rvs-health-err{background:var(--rvs-err-soft);color:var(--rvs-err);border-color:color-mix(in srgb,var(--rvs-err) 32%,transparent)}
.rvs-health-idle{background:var(--rvs-platform);color:var(--rvs-fg3)}
.rvs-fillbar{width:38px;height:4px;border-radius:2px;background:color-mix(in srgb,currentColor 20%,transparent);overflow:hidden;flex:none}
.rvs-fillbar>i{display:block;height:100%;border-radius:2px;background:currentColor}

.rvs-status{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--rvs-fg3);white-space:nowrap}
.rvs-status-dot{width:6px;height:6px;border-radius:50%;background:var(--rvs-fg4)}
.rvs-status.is-saved .rvs-status-dot{background:var(--rvs-ok)}
.rvs-status.is-dirty .rvs-status-dot{background:var(--rvs-warn)}
.rvs-status.is-busy .rvs-status-dot{background:var(--rvs-brand)}

.rvs-banner{
  flex:none;display:flex;align-items:center;gap:8px;padding:7px 12px;
  font-size:11.5px;line-height:1.45;border-bottom:1px solid var(--rvs-b2);
}
.rvs-banner-warn{background:var(--rvs-warn-soft);color:var(--rvs-warn)}
.rvs-banner-err{background:var(--rvs-err-soft);color:var(--rvs-err)}

/* ------------------------------------------- typography config popover */
.rvs-pop-anchor{position:relative;display:inline-flex}
.rvs-popover{
  position:absolute;top:calc(100% + 6px);left:0;z-index:35;width:360px;max-width:calc(100vw - 24px);
  padding:12px;border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b3);
  background:var(--rvs-l1);display:flex;flex-direction:column;gap:10px;
}
.rvs-popover-head{
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  padding-bottom:8px;border-bottom:1px solid var(--rvs-b1);
}
.rvs-presets{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.rvs-preset{
  display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:6px 8px;
  border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);background:var(--rvs-platform);
  cursor:pointer;text-align:left;
}
.rvs-preset:hover{border-color:var(--rvs-b3)}
.rvs-preset.is-active{border-color:var(--rvs-brand);background:var(--rvs-brand-soft)}
.rvs-preset b{font-size:11.5px;font-weight:600;color:var(--rvs-fg)}
.rvs-preset small{font-size:10px;color:var(--rvs-fg3)}

.rvs-sliders{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px}
.rvs-slider{display:flex;flex-direction:column;gap:3px}
.rvs-slider-head{display:flex;justify-content:space-between;font-size:11px;color:var(--rvs-fg2)}
.rvs-slider-head b{font-family:var(--rvs-mono);font-weight:600;color:var(--rvs-fg)}
.rvs-range{
  -webkit-appearance:none;appearance:none;width:100%;height:4px;border-radius:2px;
  background:linear-gradient(to right,var(--rvs-brand) var(--p,50%),var(--rvs-b2) var(--p,50%));
  outline:none;cursor:pointer;
}
.rvs-range::-webkit-slider-thumb{
  -webkit-appearance:none;width:12px;height:12px;border-radius:50%;
  background:var(--rvs-l1);border:2px solid var(--rvs-brand);cursor:pointer;
}
.rvs-range::-moz-range-thumb{
  width:12px;height:12px;border-radius:50%;background:var(--rvs-l1);border:2px solid var(--rvs-brand);cursor:pointer;
}

.rvs-swatches{display:flex;align-items:center;gap:5px}
.rvs-swatch{
  width:16px;height:16px;border-radius:var(--rvs-r-xs);border:1px solid rgba(0,0,0,.18);
  padding:0;cursor:pointer;
}
.rvs-swatch.is-active{outline:2px solid var(--rvs-fg);outline-offset:1px}
.rvs-swatch-custom{position:relative;overflow:hidden;background:conic-gradient(#ef4444,#f59e0b,#22c55e,#3b82f6,#8b5cf6,#ef4444)}
.rvs-swatch-custom input{position:absolute;inset:-4px;opacity:0;cursor:pointer}

.rvs-toggle{display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:11.5px;color:var(--rvs-fg2);user-select:none}
.rvs-toggle-track{
  position:relative;width:28px;height:16px;border-radius:999px;
  background:var(--rvs-b3);transition:background .15s;flex:none;
}
.rvs-toggle-track::after{
  content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;
  background:#ffffff;transition:transform .15s;
}
.rvs-toggle.is-on .rvs-toggle-track{background:var(--rvs-brand)}
.rvs-toggle.is-on .rvs-toggle-track::after{transform:translateX(12px)}

/* ------------------------------------------- flat card editor & source */
.rvs-cards{flex:1;padding:12px 14px 28px;display:flex;flex-direction:column;gap:8px}
.rvs-sec{
  display:flex;align-items:center;gap:7px;padding:10px 4px 4px;
  border-bottom:1px solid var(--rvs-b2);margin-top:4px;
}
.rvs-sec:first-child{padding-top:2px;margin-top:0}
.rvs-sec-icon{
  width:22px;height:22px;border-radius:var(--rvs-r-xs);
  background:var(--rvs-brand-soft);color:var(--rvs-brand);
  display:grid;place-items:center;flex:none;
}
.rvs-sec-input{
  flex:1;min-width:0;border:0;background:transparent;font-size:13px;font-weight:600;
  padding:2px 4px;border-radius:var(--rvs-r-xs);outline:none;
}
.rvs-sec-input:hover,.rvs-sec-input:focus{background:var(--rvs-platform)}

.rvs-card{
  border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);background:var(--rvs-l1);
  transition:border-color .12s;
}
.rvs-card:focus-within{border-color:color-mix(in srgb,var(--rvs-brand) 60%,var(--rvs-b2))}
.rvs-card-header{background:var(--rvs-platform)}
.rvs-card-head{
  display:flex;align-items:center;gap:6px;padding:6px 10px;
  border-bottom:1px solid var(--rvs-b1);background:var(--rvs-platform);
  border-radius:calc(var(--rvs-r-md) - 1px) calc(var(--rvs-r-md) - 1px) 0 0;
}
.rvs-card-head.is-collapsed{border-bottom:0;border-radius:calc(var(--rvs-r-md) - 1px)}
.rvs-card-kind{font-size:11px;font-weight:600;color:var(--rvs-fg2)}
.rvs-card-lines{font-family:var(--rvs-mono);font-size:10.5px;color:var(--rvs-fg4)}
.rvs-card-actions{display:flex;align-items:center;gap:2px;margin-left:auto}
.rvs-card-body{padding:8px 10px 10px;display:flex;flex-direction:column;gap:6px}

.rvs-entry-top{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr) minmax(0,.95fr);gap:6px}
.rvs-entry-bottom{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.rvs-ghost-input{
  width:100%;min-width:0;height:26px;padding:0 6px;border-radius:var(--rvs-r-xs);
  border:1px solid var(--rvs-b1);background:var(--rvs-platform);outline:none;font-size:12px;
}
.rvs-ghost-input:hover{border-color:var(--rvs-b2)}
.rvs-ghost-input:focus{background:var(--rvs-l1);border-color:var(--rvs-brand)}
.rvs-ghost-input.is-title{font-weight:600}
.rvs-ghost-input.is-right{text-align:right;color:var(--rvs-fg2);font-size:11.5px;font-family:var(--rvs-mono)}

.rvs-bullets{display:flex;flex-direction:column;gap:4px;margin-top:2px}
.rvs-bullet{
  display:flex;align-items:flex-start;gap:6px;padding:4px 6px;
  border-radius:var(--rvs-r-sm);border:1px solid transparent;
}
.rvs-bullet:hover,.rvs-bullet:focus-within{background:var(--rvs-platform);border-color:var(--rvs-b1)}
.rvs-bullet-dot{
  width:5px;height:5px;border-radius:50%;background:var(--rvs-brand);
  margin-top:8px;flex:none;
}
.rvs-bullet-text{
  flex:1;min-width:0;border:0;background:transparent;outline:none;padding:1px 2px;
  font-size:12px;line-height:1.55;resize:none;field-sizing:content;min-height:22px;
}
.rvs-bullet-ops{display:flex;align-items:center;gap:1px;opacity:0;transition:opacity .12s;flex:none}
.rvs-bullet:hover .rvs-bullet-ops,.rvs-bullet:focus-within .rvs-bullet-ops{opacity:1}
.rvs-bullet-meta{font-size:10px;color:var(--rvs-fg4);font-family:var(--rvs-mono);padding-top:3px;flex:none}
.rvs-bullet-meta.is-long{color:var(--rvs-warn);font-weight:600}
.rvs-entry-foot{display:flex;align-items:center;gap:6px;padding-top:4px;border-top:1px dashed var(--rvs-b2);flex-wrap:wrap}
.rvs-add-row{display:flex;gap:6px;justify-content:center;padding-top:6px}
.rvs-raw{
  width:100%;min-height:64px;padding:8px;border-radius:var(--rvs-r-sm);
  border:1px solid var(--rvs-b2);background:var(--rvs-platform);
  font-family:var(--rvs-mono);font-size:11.5px;line-height:1.55;resize:vertical;outline:none;
}
.rvs-raw:focus{border-color:var(--rvs-brand);background:var(--rvs-l1)}

/* Monospace source editor & diagnostics */
.rvs-src{flex:1;min-height:0;display:flex;flex-direction:column}
.rvs-src-wrap{flex:1;min-height:0;display:flex;position:relative;background:var(--rvs-l1)}
.rvs-gutter{
  flex:none;width:42px;padding:10px 6px 10px 0;text-align:right;user-select:none;overflow:hidden;
  background:var(--rvs-platform);border-right:1px solid var(--rvs-b2);
  font-family:var(--rvs-mono);font-size:11.5px;line-height:19px;color:var(--rvs-fg4);
}
.rvs-gutter>div{height:19px;padding-right:4px}
.rvs-gutter>div.is-err{color:var(--rvs-err);font-weight:700;background:var(--rvs-err-soft)}
.rvs-gutter>div.is-warn{color:var(--rvs-warn);font-weight:600;background:var(--rvs-warn-soft)}
.rvs-code{
  flex:1;min-width:0;height:100%;padding:10px 12px;border:0;background:transparent;outline:none;resize:none;
  font-family:var(--rvs-mono);font-size:12px;line-height:19px;white-space:pre;overflow:auto;tab-size:2;
}
.rvs-diags{flex:none;max-height:175px;border-top:1px solid var(--rvs-b2);background:var(--rvs-platform)}
.rvs-diags-head{
  display:flex;align-items:center;gap:6px;padding:6px 12px;font-size:11px;font-weight:600;
  color:var(--rvs-fg2);border-bottom:1px solid var(--rvs-b1);
}
.rvs-diag{
  display:flex;align-items:flex-start;gap:8px;padding:7px 12px;
  border-bottom:1px solid var(--rvs-b1);cursor:pointer;font-size:11.5px;
}
.rvs-diag:hover{background:var(--rvs-hover)}
.rvs-diag-loc{
  flex:none;font-family:var(--rvs-mono);font-size:10.5px;padding:1px 5px;
  border-radius:var(--rvs-r-xs);background:var(--rvs-err-soft);color:var(--rvs-err);font-weight:600;
}
.rvs-diag.is-warning .rvs-diag-loc{background:var(--rvs-warn-soft);color:var(--rvs-warn)}
.rvs-diag-msg{color:var(--rvs-fg);word-break:break-word}
.rvs-diag-hint{
  margin-top:4px;padding:4px 8px;border-radius:var(--rvs-r-xs);
  background:var(--rvs-brand-soft);color:var(--rvs-fg);font-size:11px;
  display:flex;align-items:center;gap:6px;
}
.rvs-diag-hint b{color:var(--rvs-brand);display:inline-flex;align-items:center;gap:3px;white-space:nowrap}

/* ------------------------------------------- full-height A4 paper preview */
.rvs-pv-bar{
  flex:none;min-height:40px;padding:6px 10px;
  display:flex;align-items:center;gap:6px;row-gap:6px;flex-wrap:wrap;
  background:var(--rvs-l1);border-bottom:1px solid var(--rvs-b2);
  min-width:0;
}
.rvs-pv-zoom{
  min-width:42px;text-align:center;font-family:var(--rvs-mono);
  font-size:11px;font-weight:600;color:var(--rvs-fg2);
}
.rvs-pv-canvas{
  flex:1;min-height:0;overflow:auto;padding:12px 12px 20px;
  display:flex;flex-direction:column;align-items:center;gap:14px;position:relative;
}
.rvs-paper{
  position:relative;background:#ffffff;border-radius:2px;flex:none;
  border:1px solid var(--rvs-b3);
}
.rvs-paper img{display:block;width:100%;height:auto;user-select:none}
.rvs-paper.is-overflow{border:2px solid var(--rvs-err)}
.rvs-pagenum{
  position:absolute;right:8px;bottom:8px;padding:1px 6px;border-radius:var(--rvs-r-xs);
  background:rgba(15,17,21,.68);color:#ffffff;font-size:10px;font-family:var(--rvs-mono);pointer-events:none;
}
.rvs-break{
  display:flex;align-items:center;justify-content:center;gap:6px;width:100%;
  color:var(--rvs-err);font-size:11px;font-weight:600;padding:4px 0;
}
.rvs-break::before,.rvs-break::after{content:"";flex:1;border-top:1.5px dashed var(--rvs-err)}
.rvs-pv-pill{
  position:sticky;top:0;z-index:3;display:inline-flex;align-items:center;gap:6px;
  padding:4px 10px;border-radius:var(--rvs-r-sm);font-size:11px;font-weight:500;
}
.rvs-pv-pill.is-stale{background:var(--rvs-warn-soft);color:var(--rvs-warn);border:1px solid color-mix(in srgb,var(--rvs-warn) 35%,transparent)}
.rvs-pv-pill.is-busy{background:var(--rvs-l1);color:var(--rvs-fg2);border:1px solid var(--rvs-b2)}

/* ------------------------------------------- XP library & JD matrix */
.rvs-xp-body{flex:1;padding:12px 14px 28px;display:flex;flex-direction:column;gap:10px}
.rvs-xp-body>*,.rvs-mx>*,.rvs-cards>*,.rvs-modal-body>*,.rvs-exp-body>*{flex-shrink:0}

.rvs-dropzone{
  display:flex;align-items:center;gap:10px;padding:10px 12px;
  border-radius:var(--rvs-r-md);border:1px dashed var(--rvs-b4);
  background:var(--rvs-platform);cursor:pointer;transition:border-color .12s,background .12s;
}
.rvs-dropzone:hover{border-color:var(--rvs-brand);background:var(--rvs-brand-soft)}
.rvs-dropzone-icon{
  width:32px;height:32px;border-radius:var(--rvs-r-sm);
  background:var(--rvs-l1);border:1px solid var(--rvs-b2);color:var(--rvs-brand);
  display:grid;place-items:center;flex:none;
}
.rvs-drop-overlay{
  position:absolute;inset:8px;z-index:30;border-radius:var(--rvs-r-lg);
  border:2px dashed var(--rvs-brand);background:color-mix(in srgb,var(--rvs-bg) 92%,var(--rvs-brand));
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;
  pointer-events:none;color:var(--rvs-brand);font-weight:600;font-size:14px;
}

.rvs-panel{border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);background:var(--rvs-l1)}
.rvs-panel-head{
  display:flex;align-items:center;gap:8px;padding:8px 12px;cursor:pointer;
  user-select:none;width:100%;border:0;background:none;text-align:left;
}
.rvs-panel-head:hover{background:var(--rvs-hover)}
.rvs-panel-body{padding:10px 12px 12px;border-top:1px solid var(--rvs-b1)}
.rvs-avatar{
  width:26px;height:26px;border-radius:var(--rvs-r-sm);
  background:var(--rvs-brand-soft);color:var(--rvs-brand);
  border:1px solid color-mix(in srgb,var(--rvs-brand) 25%,transparent);
  display:grid;place-items:center;font-weight:600;font-size:12px;flex:none;
}

.rvs-filters{display:flex;flex-direction:column;gap:8px}
.rvs-search{position:relative;flex:1;min-width:140px}
.rvs-search .rvs-icon{position:absolute;left:8px;top:50%;transform:translateY(-50%);color:var(--rvs-fg4);pointer-events:none}
.rvs-search input{padding-left:26px}

.rvs-exp{border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);background:var(--rvs-l1)}
.rvs-exp.is-open{border-color:color-mix(in srgb,var(--rvs-brand) 42%,var(--rvs-b2))}
.rvs-exp-head{display:flex;align-items:center;gap:9px;padding:9px 11px;cursor:pointer}
.rvs-exp-head:hover{background:var(--rvs-hover)}
.rvs-exp-icon{
  width:28px;height:28px;border-radius:var(--rvs-r-sm);
  display:grid;place-items:center;flex:none;border:1px solid var(--rvs-b1);
}
.rvs-exp-title{font-weight:600;font-size:12.5px}
.rvs-exp-sub{font-size:11px;color:var(--rvs-fg3)}
.rvs-exp-stats{display:flex;align-items:center;gap:5px;margin-left:auto;flex:none}
.rvs-exp-body{
  padding:0 11px 11px;border-top:1px solid var(--rvs-b1);
  display:flex;flex-direction:column;gap:8px;background:var(--rvs-bg);
  border-radius:0 0 calc(var(--rvs-r-md) - 1px) calc(var(--rvs-r-md) - 1px);
}

.rvs-star{
  border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);
  background:var(--rvs-l1);padding:8px 10px;display:flex;flex-direction:column;gap:6px;
}
.rvs-star.is-verified{border-left:2px solid var(--rvs-ok)}
.rvs-star-summary{display:flex;align-items:flex-start;gap:6px;cursor:pointer}
.rvs-star-preview{font-size:12px;line-height:1.55;color:var(--rvs-fg)}
.rvs-star-preview strong{font-weight:600}
.rvs-star-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.rvs-star-k{
  display:inline-grid;place-items:center;width:15px;height:15px;border-radius:3px;
  font-size:10px;font-weight:700;font-family:var(--rvs-mono);margin-right:4px;
  background:var(--rvs-brand-soft);color:var(--rvs-brand);
}
.rvs-star-k.r{background:var(--rvs-ok-soft);color:var(--rvs-ok)}
.rvs-section-title{
  font-size:11px;font-weight:600;color:var(--rvs-fg3);letter-spacing:.03em;
  display:flex;align-items:center;gap:5px;
}

/* Matrix pane */
.rvs-mx{flex:1;padding:12px 14px 28px;display:flex;flex-direction:column;gap:14px}
.rvs-mx-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start}
.rvs-mx-grid.is-2col{grid-template-columns:minmax(0,.95fr) minmax(0,1.05fr)}

.rvs-jd{
  border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);background:var(--rvs-l1);
  padding:9px 11px;cursor:pointer;display:flex;flex-direction:column;gap:6px;
  transition:border-color .12s,background .12s;
}
.rvs-jd:hover{border-color:var(--rvs-b3)}
.rvs-jd.is-active{border-color:var(--rvs-brand);background:var(--rvs-brand-soft)}
.rvs-jd-title{font-weight:600;font-size:12.5px}
.rvs-kw{
  font-size:10.5px;padding:1px 6px;border-radius:var(--rvs-r-xs);
  background:var(--rvs-platform);color:var(--rvs-fg2);border:1px solid var(--rvs-b1);
}
.rvs-kw.is-hit{background:var(--rvs-ok-soft);color:var(--rvs-ok);border-color:color-mix(in srgb,var(--rvs-ok) 28%,transparent);font-weight:500}

.rvs-ver{
  border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);background:var(--rvs-l1);
  padding:10px 12px;display:flex;flex-direction:column;gap:7px;
}
.rvs-ver.is-current{border-color:var(--rvs-brand)}
.rvs-lineage{display:flex;align-items:center;gap:4px;font-size:11px;color:var(--rvs-fg3);font-family:var(--rvs-mono);flex-wrap:wrap}
.rvs-lineage span{padding:0 5px;border-radius:var(--rvs-r-xs);background:var(--rvs-platform);border:1px solid var(--rvs-b1)}
.rvs-lineage span.is-self{background:var(--rvs-brand-soft);color:var(--rvs-brand);font-weight:600}
.rvs-ver-actions{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding-top:4px;border-top:1px solid var(--rvs-b1)}
.rvs-guard{
  border-radius:var(--rvs-r-md);border:1px solid color-mix(in srgb,var(--rvs-warn) 40%,transparent);
  background:var(--rvs-warn-soft);padding:9px 11px;display:flex;gap:8px;align-items:flex-start;
  font-size:12px;line-height:1.5;color:var(--rvs-fg);
}
.rvs-guard b{color:var(--rvs-warn)}

/* ------------------------------------------- modals, drawers, empty, toasts */
.rvs-modal-backdrop{
  position:fixed;inset:0;z-index:60;background:var(--rvs-mask);
  display:flex;align-items:center;justify-content:center;padding:20px;
}
.rvs-modal{
  width:100%;max-width:520px;max-height:min(86vh,740px);
  border-radius:var(--rvs-r-lg);background:var(--rvs-l1);border:1px solid var(--rvs-b3);
  display:flex;flex-direction:column;overflow:hidden;
}
.rvs-modal-wide{max-width:660px}
.rvs-modal-head{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--rvs-b2)}
.rvs-modal-title{font-size:14px;font-weight:600;flex:1}
.rvs-modal-sub{font-size:11.5px;color:var(--rvs-fg3);margin-top:2px}
.rvs-modal-body{flex:1;min-height:0;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px}
.rvs-modal-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:10px 16px;border-top:1px solid var(--rvs-b2);background:var(--rvs-platform)}

.rvs-mode{
  display:flex;align-items:flex-start;gap:9px;padding:9px 11px;
  border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);cursor:pointer;background:var(--rvs-l1);
}
.rvs-mode:hover{border-color:var(--rvs-b3)}
.rvs-mode.is-active{border-color:var(--rvs-brand);background:var(--rvs-brand-soft)}
.rvs-mode.is-danger.is-active{border-color:var(--rvs-err);background:var(--rvs-err-soft)}
.rvs-radio{width:14px;height:14px;border-radius:50%;border:1.5px solid var(--rvs-fg3);margin-top:2px;flex:none;display:grid;place-items:center}
.rvs-mode.is-active .rvs-radio{border-color:var(--rvs-brand)}
.rvs-mode.is-active .rvs-radio::after{content:"";width:7px;height:7px;border-radius:50%;background:var(--rvs-brand)}
.rvs-mode.is-danger.is-active .rvs-radio{border-color:var(--rvs-err)}
.rvs-mode.is-danger.is-active .rvs-radio::after{background:var(--rvs-err)}
.rvs-mode-title{font-weight:600;font-size:12.5px}
.rvs-mode-desc{font-size:11.5px;color:var(--rvs-fg3);margin-top:1px}
.rvs-extract{border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);padding:8px 10px;background:var(--rvs-platform);font-size:11.5px}
.rvs-extract ul{margin:4px 0 0;padding-left:16px;color:var(--rvs-fg2)}
.rvs-extract li{margin:2px 0}

.rvs-drawer-backdrop{position:absolute;inset:0;z-index:24;background:var(--rvs-mask)}
.rvs-drawer{
  position:absolute;top:0;right:0;bottom:0;z-index:25;width:min(420px,92%);
  background:var(--rvs-l1);border-left:1px solid var(--rvs-b3);
  display:flex;flex-direction:column;
}
.rvs-drawer-head{padding:10px 12px;border-bottom:1px solid var(--rvs-b2);display:flex;flex-direction:column;gap:8px}
.rvs-pick-group{
  padding:6px 12px 4px;font-size:11px;font-weight:600;color:var(--rvs-fg3);
  background:var(--rvs-platform);position:sticky;top:0;display:flex;align-items:center;gap:6px;
  border-bottom:1px solid var(--rvs-b1);
}
.rvs-pick{padding:8px 12px;border-bottom:1px solid var(--rvs-b1);cursor:pointer;display:flex;flex-direction:column;gap:4px}
.rvs-pick:hover{background:var(--rvs-brand-soft)}
.rvs-pick-text{font-size:12px;line-height:1.5}
.rvs-pick-meta{display:flex;align-items:center;gap:5px;flex-wrap:wrap}

.rvs-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:28px 18px;gap:8px;color:var(--rvs-fg3)}
.rvs-empty-icon{width:38px;height:38px;border-radius:var(--rvs-r-md);background:var(--rvs-platform);border:1px solid var(--rvs-b2);color:var(--rvs-fg2);display:grid;place-items:center}
.rvs-empty-title{font-size:13px;font-weight:600;color:var(--rvs-fg)}
.rvs-empty-hint{font-size:12px;max-width:320px;line-height:1.55}

.rvs-hero{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 24px;text-align:center;gap:14px}
.rvs-hero-mark{
  width:48px;height:48px;border-radius:var(--rvs-r-lg);
  background:var(--rvs-brand-soft);color:var(--rvs-brand);
  border:1px solid color-mix(in srgb,var(--rvs-brand) 28%,transparent);
  display:grid;place-items:center;
}
.rvs-hero h3{margin:0;font-size:16px;font-weight:600}
.rvs-hero p{margin:0;font-size:12.5px;color:var(--rvs-fg2);max-width:380px;line-height:1.6}
.rvs-steps{display:flex;flex-direction:column;gap:6px;text-align:left;width:100%;max-width:380px;padding:12px 14px;border-radius:var(--rvs-r-md);background:var(--rvs-platform);border:1px solid var(--rvs-b2);font-size:12px;color:var(--rvs-fg2)}
.rvs-steps div{display:flex;gap:8px;align-items:baseline}
.rvs-steps i{font-style:normal;font-family:var(--rvs-mono);font-size:10.5px;font-weight:700;color:var(--rvs-brand);background:var(--rvs-brand-soft);width:18px;height:18px;border-radius:var(--rvs-r-xs);display:inline-grid;place-items:center;flex:none}

.rvs-toasts{position:absolute;left:16px;bottom:14px;z-index:55;display:flex;flex-direction:column;gap:6px;pointer-events:none;max-width:360px}
.rvs-toast{
  pointer-events:auto;padding:8px 12px;border-radius:var(--rvs-r-md);
  background:var(--dsw-alias-toast-bg,#2c2c2e);color:var(--dsw-alias-toast-label,#ffffff);
  font-size:12px;display:flex;align-items:center;gap:7px;border:1px solid var(--rvs-b3);
}
.rvs-toast.is-error{background:var(--rvs-err);color:#ffffff;border-color:transparent}
.rvs-toast.is-warn{background:var(--rvs-warn);color:#ffffff;border-color:transparent}
.rvs-toast.is-success{background:var(--rvs-ok);color:#ffffff;border-color:transparent}

.rvs-skel{border-radius:var(--rvs-r-sm);background:var(--dsw-alias-bg-skeleton,var(--rvs-platform));animation:rvs-pulse 1.3s ease-in-out infinite}
@keyframes rvs-pulse{50%{opacity:.5}}
.rvs-check{display:inline-flex;align-items:center;gap:5px;cursor:pointer;user-select:none}
.rvs-check input{accent-color:var(--rvs-brand);margin:0}

/* ------------------------------------------- guided onboarding wizard */
.rvs-onboarding-host{background:var(--rvs-platform)}
.rvs-ob-wrap{
  width:100%;max-width:800px;margin:0 auto;padding:12px 20px 20px;
  display:flex;flex-direction:column;gap:9px;
}
.rvs-ob-head{
  display:flex;flex-direction:column;gap:8px;padding:10px 14px;
  border-radius:var(--rvs-r-md);background:var(--rvs-l1);border:1px solid var(--rvs-b2);
}
.rvs-ob-title-row{display:flex;align-items:center;gap:10px}
.rvs-ob-mark{
  width:34px;height:34px;border-radius:var(--rvs-r-md);flex:none;
  background:var(--rvs-brand-soft);color:var(--rvs-brand);
  border:1px solid color-mix(in srgb,var(--rvs-brand) 25%,transparent);
  display:grid;place-items:center;
}
.rvs-ob-title{margin:0;font-size:14.5px;font-weight:600;color:var(--rvs-fg)}
.rvs-ob-sub{margin:1px 0 0;font-size:11.5px;color:var(--rvs-fg2);line-height:1.4}

.rvs-ob-steps{display:flex;align-items:center;gap:8px;padding-top:8px;border-top:1px solid var(--rvs-b1)}
.rvs-ob-step{
  flex:1;display:flex;align-items:center;gap:8px;padding:5px 10px;
  border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);background:var(--rvs-platform);
  cursor:pointer;text-align:left;transition:border-color .12s,background .12s;
}
.rvs-ob-step:hover{border-color:var(--rvs-b3)}
.rvs-ob-step.is-active{
  background:var(--rvs-brand-soft);border-color:color-mix(in srgb,var(--rvs-brand) 45%,transparent);
}
.rvs-ob-step.is-done{border-color:color-mix(in srgb,var(--rvs-ok) 35%,var(--rvs-b2))}
.rvs-ob-step-num{
  width:20px;height:20px;border-radius:50%;flex:none;
  display:grid;place-items:center;font-family:var(--rvs-mono);font-size:11px;font-weight:700;
  background:var(--rvs-l1);color:var(--rvs-fg2);border:1px solid var(--rvs-b2);
}
.rvs-ob-step.is-active .rvs-ob-step-num{
  background:var(--rvs-brand);color:#ffffff;border-color:var(--rvs-brand);
}
.rvs-ob-step.is-done .rvs-ob-step-num{
  background:var(--rvs-ok-soft);color:var(--rvs-ok);border-color:color-mix(in srgb,var(--rvs-ok) 40%,transparent);
}
.rvs-ob-step-text{display:flex;flex-direction:column;min-width:0}
.rvs-ob-step-text b{font-size:12px;font-weight:600;color:var(--rvs-fg)}
.rvs-ob-step-text small{font-size:10.5px;color:var(--rvs-fg3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rvs-ob-step-line{width:18px;height:1px;background:var(--rvs-b3);flex:none}

.rvs-ob-stack{display:flex;flex-direction:column;gap:9px}
.rvs-ob-card{
  display:flex;flex-direction:column;gap:8px;padding:10px 14px;
  border-radius:var(--rvs-r-md);background:var(--rvs-l1);border:1px solid var(--rvs-b2);
}
.rvs-ob-sec-head{
  display:flex;align-items:center;gap:6px;flex-wrap:wrap;
  font-size:12px;font-weight:600;color:var(--rvs-fg);padding-bottom:6px;border-bottom:1px solid var(--rvs-b1);
}
.rvs-ob-sec-head>.rvs-icon{color:var(--rvs-brand)}
.rvs-ob-grade-pills{display:flex;align-items:center;gap:6px;flex-wrap:wrap}

.rvs-ob-intents{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.rvs-ob-intent{
  display:flex;flex-direction:column;gap:4px;padding:8px 10px;
  border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);background:var(--rvs-platform);
  cursor:pointer;transition:border-color .12s,background .12s;
}
.rvs-ob-intent:hover{border-color:var(--rvs-b3)}
.rvs-ob-intent.is-active{
  border-color:var(--rvs-brand);background:var(--rvs-brand-soft);
}
.rvs-ob-intent.is-active .rvs-radio{border-color:var(--rvs-brand)}
.rvs-ob-intent.is-active .rvs-radio::after{content:"";width:7px;height:7px;border-radius:50%;background:var(--rvs-brand)}
.rvs-ob-intent-top{display:flex;align-items:center;gap:7px}
.rvs-ob-intent-title{font-size:12px;font-weight:600;color:var(--rvs-fg)}
.rvs-ob-intent-desc{font-size:11px;color:var(--rvs-fg2);line-height:1.4;padding-left:21px}

.rvs-ob-channels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.rvs-ob-channel{
  padding:6px 9px;border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);
  background:var(--rvs-platform);display:flex;flex-direction:column;gap:2px;
}
.rvs-ob-channel-name{font-size:11.5px;font-weight:600;color:var(--rvs-fg)}
.rvs-ob-channel-tip{font-size:10.5px;color:var(--rvs-fg2);line-height:1.38}

.rvs-ob-foot{
  display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
  padding-top:6px;border-top:1px solid var(--rvs-b1);
}
.rvs-ob-hint{
  flex:1;min-width:180px;display:flex;align-items:center;gap:5px;
  font-size:11.5px;color:var(--rvs-fg2);
}
.rvs-ob-hint>.rvs-icon{color:var(--rvs-warn)}
.rvs-ob-cta{height:30px;padding:0 13px;font-size:12px;font-weight:600}

.rvs-ob-undecided{
  display:flex;align-items:center;justify-content:space-between;gap:12px;
  padding:8px 14px;border-radius:var(--rvs-r-md);
  border:1px dashed var(--rvs-b3);background:var(--rvs-l1);
}
.rvs-ob-undecided-info{display:flex;align-items:flex-start;gap:9px;min-width:0;flex:1}
.rvs-ob-undecided-info>.rvs-icon{color:var(--rvs-brand);margin-top:2px}
.rvs-ob-undecided-info div{display:flex;flex-direction:column;gap:2px;min-width:0}
.rvs-ob-undecided-info b{font-size:12px;font-weight:600;color:var(--rvs-fg)}
.rvs-ob-undecided-info span{font-size:11.5px;color:var(--rvs-fg2);line-height:1.45}

/* ------------------------------------------- embedded copilot sidebar */
.rvs-copilot{
  flex:0 0 380px;width:380px;min-width:320px;max-width:400px;height:100%;
  display:flex;flex-direction:column;background:var(--rvs-bg);
  border-left:1px solid var(--rvs-b2);overflow:hidden;
  container-type:inline-size;
}
@media (max-width: 1260px){
  .rvs-copilot{flex:0 0 340px;width:340px}
}
.rvs-copilot-head{
  flex:none;min-height:40px;padding:4px 8px;
  display:flex;align-items:center;gap:6px;min-width:0;
  background:var(--rvs-l1);border-bottom:1px solid var(--rvs-b2);
}
.rvs-copilot-tabs{
  flex:1;min-width:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));
  gap:2px;padding:2px;border-radius:var(--rvs-r-sm);
  background:var(--rvs-platform);border:1px solid var(--rvs-b2);
}
.rvs-copilot-tab{
  display:inline-flex;align-items:center;justify-content:center;gap:4px;
  height:24px;padding:0 4px;border-radius:var(--rvs-r-xs);min-width:0;overflow:hidden;
  border:1px solid transparent;background:transparent;color:var(--rvs-fg3);
  cursor:pointer;font-size:11.5px;font-weight:500;white-space:nowrap;
  transition:background .12s,color .12s,border-color .12s;
}
@container (max-width: 345px){
  .rvs-copilot-tab{font-size:11px;gap:3px;padding:0 2px}
}
.rvs-copilot-tab:hover{color:var(--rvs-fg);background:var(--rvs-hover)}
.rvs-copilot-tab.is-active{
  background:var(--rvs-l1);color:var(--rvs-brand);font-weight:600;border-color:var(--rvs-b2);
}

.rvs-copilot-rolebar{
  flex:none;display:flex;align-items:center;gap:6px;padding:5px 10px;
  background:var(--rvs-platform);border-bottom:1px solid var(--rvs-b2);
}
.rvs-copilot-roledesc{
  flex:1;min-width:0;font-size:11px;color:var(--rvs-fg2);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}

/* Native DSH conversation.content host */
.rvs-copilot-native-wrap{
  flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;position:relative;
}
.rvs-copilot-native-host{
  flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;
}
.rvs-copilot-native-host [data-conversation-header]{display:none !important}
.rvs-copilot-loading{
  flex:1;display:flex;align-items:center;justify-content:center;gap:8px;
  color:var(--rvs-fg3);font-size:12px;
}
.rvs-copilot-portal-prompts{padding:0 8px 4px}
.rvs-copilot-portal-prompts .rvs-copilot-prompts{
  border:1px solid var(--rvs-b2);border-radius:var(--rvs-r-md);
}

/* Standalone preview / test harness conversation shell */
.rvs-copilot-standalone{
  flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;
}
.rvs-copilot-feed{
  flex:1;min-height:0;padding:14px 12px;display:flex;flex-direction:column;gap:10px;
}
.rvs-copilot-welcome{
  margin:auto 0;display:flex;flex-direction:column;align-items:center;text-align:center;
  gap:8px;padding:14px 10px;
}
.rvs-copilot-welcome-icon{
  width:38px;height:38px;border-radius:var(--rvs-r-md);
  background:var(--rvs-brand-soft);color:var(--rvs-brand);
  border:1px solid color-mix(in srgb,var(--rvs-brand) 25%,transparent);
  display:grid;place-items:center;
}
.rvs-copilot-welcome-title{font-size:13px;font-weight:600;color:var(--rvs-fg)}
.rvs-copilot-welcome-desc{margin:0;font-size:11.5px;color:var(--rvs-fg2);line-height:1.5;max-width:310px}
.rvs-copilot-context-card{
  width:100%;margin-top:6px;padding:9px 10px;border-radius:var(--rvs-r-sm);
  border:1px solid var(--rvs-b2);background:var(--rvs-platform);
  display:flex;flex-direction:column;gap:5px;text-align:left;font-size:11px;
}
.rvs-copilot-ctx-row{display:flex;align-items:center;gap:6px;color:var(--rvs-fg2);min-width:0}
.rvs-copilot-ctx-row>.rvs-icon{color:var(--rvs-brand)}

.rvs-copilot-msgs{display:flex;flex-direction:column;gap:10px}
.rvs-copilot-msg{display:flex;flex-direction:column;gap:3px}
.rvs-copilot-msg-meta{display:flex;justify-content:space-between;font-size:10.5px;color:var(--rvs-fg3);padding:0 2px}
.rvs-copilot-msg-bubble{
  padding:8px 10px;border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);
  background:var(--rvs-platform);color:var(--rvs-fg);font-size:12px;line-height:1.55;
  white-space:pre-wrap;word-break:break-word;
}
.rvs-copilot-msg.is-user .rvs-copilot-msg-bubble{
  background:var(--rvs-brand-soft);border-color:color-mix(in srgb,var(--rvs-brand) 32%,transparent);
}

/* Quick Prompt Template chips strip right above composer */
.rvs-copilot-prompts{
  flex:none;display:flex;flex-direction:column;gap:6px;padding:7px 10px;
  background:var(--rvs-platform);border-top:1px solid var(--rvs-b2);
}
.rvs-copilot-prompts-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.rvs-copilot-prompts-toggle{
  display:inline-flex;align-items:center;gap:4px;padding:0;border:0;background:none;
  color:var(--rvs-fg2);font-size:11px;font-weight:600;cursor:pointer;
}
.rvs-copilot-prompts-toggle:hover{color:var(--rvs-fg)}
.rvs-copilot-prompts-toggle>.rvs-icon:first-child{color:var(--rvs-brand)}
.rvs-copilot-chip-list{display:flex;flex-wrap:wrap;gap:5px}
.rvs-copilot-tpl-chip{
  display:inline-flex;align-items:center;gap:4px;height:23px;padding:0 8px;
  border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);background:var(--rvs-l1);
  color:var(--rvs-fg);font-size:11px;cursor:pointer;max-width:100%;
  transition:background .12s,border-color .12s,color .12s;
}
.rvs-copilot-tpl-chip:hover{
  background:var(--rvs-brand-soft);border-color:color-mix(in srgb,var(--rvs-brand) 42%,transparent);color:var(--rvs-brand);
}
.rvs-copilot-tpl-chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* Standalone Composer Box */
.rvs-copilot-composer{
  flex:none;padding:8px 10px 10px;background:var(--rvs-l1);border-top:1px solid var(--rvs-b2);
  display:flex;flex-direction:column;gap:6px;
}
.rvs-copilot-input{
  width:100%;min-height:68px;max-height:210px;padding:8px 10px;
  border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b3);
  background:var(--rvs-input-bg);color:var(--rvs-fg);outline:none;
  font-size:12px;line-height:1.55;resize:vertical;
}
.rvs-copilot-input:focus{border-color:var(--rvs-brand)}
.rvs-copilot-input::placeholder{color:var(--rvs-fg4)}
.rvs-copilot-composer-foot{display:flex;align-items:center;justify-content:space-between;gap:8px}

/* ------------------------------------------- application kanban board */
.rvs-kb-top{
  flex:none;padding:10px 12px;display:flex;flex-direction:column;gap:8px;
  background:var(--rvs-platform);border-bottom:1px solid var(--rvs-b2);
}
.rvs-kb-funnel{
  display:flex;align-items:stretch;gap:8px;flex-wrap:wrap;
}
.rvs-kb-kpi{
  display:flex;align-items:baseline;gap:6px;padding:6px 10px;
  border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);background:var(--rvs-l1);
}
.rvs-kb-kpi.is-ok{border-color:color-mix(in srgb,var(--rvs-ok) 32%,var(--rvs-b2))}
.rvs-kb-kpi-label{font-size:11px;color:var(--rvs-fg3);font-weight:500}
.rvs-kb-kpi-val{font-size:14px;font-weight:700;color:var(--rvs-fg)}
.rvs-kb-kpi.is-ok .rvs-kb-kpi-val{color:var(--rvs-ok)}
.rvs-kb-kpi-sub{font-size:10.5px;color:var(--rvs-fg4);font-family:var(--rvs-mono)}

.rvs-kb-ab{
  display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:4px 10px;
  border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);background:var(--rvs-l1);
  flex:1;min-width:200px;
}
.rvs-kb-ab-title{font-size:11px;font-weight:600;color:var(--rvs-fg3);white-space:nowrap}

.rvs-kb-filters{
  display:flex;align-items:center;gap:8px;flex-wrap:wrap;
}

.rvs-kb-board{
  flex:1;min-height:0;min-width:0;padding:12px;
  display:flex;flex-direction:row;align-items:stretch;gap:10px;
  overflow-x:auto;overflow-y:hidden;background:var(--rvs-bg);
}
.rvs-kb-board::-webkit-scrollbar{height:6px}
.rvs-kb-board::-webkit-scrollbar-thumb{background:var(--dsw-alias-scrollbar-bg-l1,var(--rvs-b3));border-radius:3px}

.rvs-kb-col{
  flex:0 0 264px;width:264px;min-height:0;height:100%;
  display:flex;flex-direction:column;
  border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);background:var(--rvs-platform);
  overflow:hidden;
}
.rvs-kb-col-head{
  flex:none;display:flex;align-items:center;gap:7px;padding:8px 10px;
  background:var(--rvs-l1);border-bottom:1px solid var(--rvs-b2);
}
.rvs-kb-dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--rvs-fg4)}
.rvs-kb-dot.is-brand{background:var(--rvs-brand)}
.rvs-kb-dot.is-warn{background:var(--rvs-warn)}
.rvs-kb-dot.is-ok{background:var(--rvs-ok)}
.rvs-kb-dot.is-err{background:var(--rvs-err)}
.rvs-kb-col-title{font-size:12px;font-weight:600;color:var(--rvs-fg);flex:1;min-width:0}
.rvs-kb-col-count{
  font-size:10.5px;font-weight:600;padding:1px 6px;border-radius:999px;
  background:var(--rvs-platform);border:1px solid var(--rvs-b2);color:var(--rvs-fg2);
}
.rvs-kb-col-body{
  flex:1;min-height:0;padding:8px;display:flex;flex-direction:column;gap:8px;
}
.rvs-kb-empty{
  padding:16px 10px;text-align:center;font-size:11px;color:var(--rvs-fg4);
  border:1px dashed var(--rvs-b2);border-radius:var(--rvs-r-sm);line-height:1.5;
}

.rvs-kb-card{
  flex:none;border-radius:var(--rvs-r-md);border:1px solid var(--rvs-b2);background:var(--rvs-l1);
  padding:9px 10px;display:flex;flex-direction:column;gap:6px;
  transition:border-color .12s;
}
.rvs-kb-card:hover{border-color:var(--rvs-b3)}
.rvs-kb-card-top{display:flex;align-items:flex-start;gap:6px}
.rvs-kb-card-title-wrap{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.rvs-kb-company{font-size:12.5px;font-weight:600;color:var(--rvs-fg)}
.rvs-kb-role{font-size:11.5px;color:var(--rvs-fg2)}

.rvs-kb-meta{display:flex;flex-direction:column;gap:3px;font-size:11px;color:var(--rvs-fg3)}
.rvs-kb-meta-item{display:inline-flex;align-items:center;gap:4px;font-family:var(--rvs-mono)}
.rvs-kb-meta-item.is-highlight{color:var(--rvs-warn);font-weight:500}

.rvs-kb-warn{
  display:flex;align-items:flex-start;gap:5px;padding:5px 7px;border-radius:var(--rvs-r-xs);
  background:var(--rvs-warn-soft);border:1px solid color-mix(in srgb,var(--rvs-warn) 32%,transparent);
  color:var(--rvs-warn);font-size:10.5px;line-height:1.4;
}
.rvs-kb-note{
  font-size:11px;color:var(--rvs-fg2);line-height:1.45;
  padding:5px 7px;border-radius:var(--rvs-r-xs);background:var(--rvs-platform);
  border:1px solid var(--rvs-b1);word-break:break-word;
}
.rvs-kb-actions{
  display:flex;align-items:center;gap:5px;flex-wrap:wrap;
  padding-top:5px;border-top:1px solid var(--rvs-b1);
}

.rvs-kb-drawer{
  display:flex;flex-direction:column;gap:7px;padding:8px;margin-top:2px;
  border-radius:var(--rvs-r-sm);border:1px solid var(--rvs-b2);background:var(--rvs-platform);
}

.rvs-kb-timeline{
  margin:2px 0 0;padding:6px 0 0;list-style:none;border-top:1px dashed var(--rvs-b2);
  display:flex;flex-direction:column;gap:6px;
}
.rvs-kb-tl-item{display:flex;align-items:flex-start;gap:7px}
.rvs-kb-tl-dot{
  width:6px;height:6px;border-radius:50%;background:var(--rvs-brand);
  margin-top:5px;flex:none;
}
.rvs-kb-tl-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.rvs-kb-tl-note{font-size:11px;color:var(--rvs-fg2);line-height:1.45;word-break:break-word}
`;

const STYLE_TAG_ID = "dsh-reversume/studio.css";

/** Idempotently inject the Studio stylesheet into `document.head`. */
export function ensureStudioStyles(): void {
  if (typeof document === "undefined") return;
  const existing = document.querySelector(`style[data-plugin-css="${STYLE_TAG_ID}"]`);
  if (existing) {
    if (existing.textContent !== STUDIO_CSS) existing.textContent = STUDIO_CSS;
    return;
  }
  const tag = document.createElement("style");
  tag.dataset.plugin = "dsh-reversume";
  tag.dataset.pluginCss = STYLE_TAG_ID;
  tag.textContent = STUDIO_CSS;
  document.head.appendChild(tag);
}
