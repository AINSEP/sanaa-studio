/* Temporary look for the whole of Studio. Replaced by the real layout. */
(() => {
const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const ids = ['trial', 'trial2', 'trial3', 'trial4', 'lookmenu', 'trialbar', 'trialrail', 'trialpanel', 'triallogo', 'trialtip', 'lookbar', 'lookpages', 'lookmods', 'looksets', 'lookbrand'];
const css = `.studio-shell{display:block!important;position:relative;height:100vh} .studio-sidebar,.studio-toolbar,.studio-editor-bar{display:none!important} .studio-main{position:absolute!important;inset:0!important} .studio-editor{grid-template-rows:minmax(0,1fr)!important} .studio-assistant[data-placement=editor]{position:absolute!important;right:0;top:68px;bottom:0;margin:0!important;width:290px!important} #trialbar{position:absolute;top:0;right:8px;height:32px;display:flex;align-items:center;gap:2px;z-index:5;font:13px Inter,system-ui,sans-serif} #trialbar button{all:unset;color:#ddd;padding:4px 10px;border-radius:4px;cursor:pointer} #trialbar button:hover{background:#444} #trialbar button.on{background:#1f6feb;color:#fff}
.studio-shell>.notice:not([data-succeeded=true]){position:absolute!important;left:50%;top:76px;transform:translateX(-50%)}
.studio-shell>.notice{z-index:60!important;background:#1a1a1a!important;color:#dedede!important;border:1px solid #4a4a4a!important;border-radius:4px;padding:8px 14px!important;font:12px/1.4 Inter,sans-serif;max-width:420px}
#trialbar{z-index:50!important}`;
const menuCss = `#lookpop{position:absolute;top:32px;z-index:70;min-width:190px;max-height:70vh;overflow:auto;background:#2b2b2b;border:1px solid #1e1e1e;border-radius:4px;padding:4px;box-shadow:0 8px 24px rgb(0 0 0/.5);font:400 12px/1 Inter,sans-serif}
#lookpop button{all:unset;display:block;box-sizing:border-box;width:100%;padding:8px 10px;border-radius:3px;color:#dedede;cursor:pointer;white-space:nowrap}
#lookpop button:hover,#lookpop button:focus-visible{background:#378ef0;color:#fff}
#lookpop hr{border:0;border-top:1px solid #444;margin:4px 0}
#lookpop p{margin:0;padding:8px 10px;color:#b2b2b2}`;
const pagesCss = `/* tokens: PhotoCraft's own colours, sizes and font for every Studio page */
html.look{--bg:var(--k)!important;--surface:var(--k)!important;--surface-2:var(--k2)!important;--surface-3:#424242!important;--fg:#dedede!important;--fg-2:#c8c8c8!important;--muted:#b2b2b2!important;--faint:#9a9a9a!important;--border:#1e1e1e!important;--border-strong:#4e4e4e!important;--highlight:#378ef0!important;--highlight-ink:#fff!important;--accent-text:#6cb0f7!important;--accent-dim:#2b4a6e!important;--primary:#378ef0!important;--primary-ink:#fff!important;--primary-dim:#424242!important;--focus-ring:#378ef0!important;--selected-ring:#378ef0!important;--selected-text:#fff!important;--selected-text-on-tint:#fff!important;--nav-bg:var(--k)!important;--nav-border:#1e1e1e!important;--ok:#7ed3a1!important;--ok-bg:#25382c!important;--danger:#ff9a90!important;--danger-bg:#472a2a!important;--warning:#f2c063!important;--overlay:rgb(0 0 0/.5)!important;
--font-ui:Inter,'Inter Tight Variable',system-ui,sans-serif!important;--font-display:Inter,'Inter Tight Variable',system-ui,sans-serif!important;--font-mono:Inter,'Inter Tight Variable',system-ui,sans-serif!important;--weight-display:600!important;--weight-heading:600!important;--weight-strong:400!important;--weight-body:400!important;--tracking-display:0!important;
--text-2xs:11px!important;--text-xs:11px!important;--text-sm:12px!important;--text-base:12px!important;--text-md:12px!important;--text-lg:13px!important;--text-xl:13px!important;--text-display:12px!important;--r-sm:3px!important;--r-md:4px!important;--r-lg:4px!important;--r-control:3px!important;--shadow-md:0 8px 24px rgb(0 0 0/.5)!important;color-scheme:dark!important;background:var(--k)!important}
html.look body{background:var(--k)!important}
/* the frame */
.studio-toolbar{display:block!important;position:absolute!important;top:68px;right:0;left:0;height:0;padding:0!important;border:0!important;background:none!important;z-index:60}
.studio-toolbar>.studio-toolbar-group,.studio-toolbar>.toolbar-caption,.studio-dock-resizer{display:none!important}
.studio-shell{overflow:hidden;background:var(--k)!important}
.studio-shell #trialrail{right:360px!important;border-right:1px solid #1e1e1e}
.studio-shell #trialpanel.open{right:0!important}
.studio-shell.ai-on .studio-assistant.studio-assistant.studio-assistant{position:absolute!important;inset:68px 0 0 auto!important;margin:0!important;width:360px!important;border-inline-start:0!important;box-shadow:none!important;z-index:5}
.studio-shell.ai-on .sanaa-chat-header{border-radius:0!important}
#lookbar{display:none;position:absolute;top:0;left:0;right:0;height:32px;background:var(--k);border-bottom:1px solid #1e1e1e;z-index:40;padding-left:36px;align-items:center;box-sizing:border-box}
.look-page #lookbar{display:flex}
#lookbar button{all:unset;font:400 12px/1 Inter,sans-serif;color:#dedede;height:24px;padding:0 8px;border-radius:3px;display:flex;align-items:center;cursor:pointer}
#lookbar button:hover,#lookbar button.open{background:#424242}
#lookbar button:focus-visible,#trialbar button:focus-visible{outline:1px solid #378ef0!important}
#lookpop button[disabled]{color:#8a8a8a;cursor:default;background:none!important}
#lookpop button.now::after{content:'\\2713';float:right;margin-left:16px}
/* every page: strip on top, work area below */
.look-page>.studio-main{inset:32px 0 0 0!important;background:var(--k2)!important;overflow:hidden!important;border-radius:0!important;container-type:inline-size}
.look-page>.studio-main::before{content:'';position:absolute;inset:0 0 auto 0;height:36px;background:var(--k);border-bottom:1px solid #1e1e1e;box-sizing:border-box}
.look-page>.studio-main>div{position:static!important}
.look-page .workspace-content{position:static!important;box-sizing:border-box;height:calc(100dvh - 68px);min-height:0!important;margin:36px 0 0!important;border:0!important;border-radius:0!important;background:var(--k2)!important;overflow:auto;container-type:normal!important}
.look-page.ai-on .workspace-content{margin-right:400px!important}
.look-page .page{position:static;max-width:none;margin:0;padding:12px;gap:12px}
.look-page .page-heading{position:absolute;top:0;left:0;right:0;height:36px;padding:0 8px 0 12px;margin:0;display:flex;flex-wrap:nowrap;align-items:center;pointer-events:none}
.look-page .page-heading>*{pointer-events:auto}
.look-page .page-intro>:not(h1){display:none!important}
.look-page .page-intro h1{margin:0;font:600 12px/1 Inter,sans-serif;color:#fff;white-space:nowrap}
.look-page .page-heading-actions{align-self:center;display:flex;align-items:center;gap:6px;margin-left:auto}
.look-page :is(.page,.flyout) :is(button:not([role=tab]),input:not([type=checkbox],[type=radio],[type=range],[type=hidden],[type=color]),select,summary){min-height:24px;padding:3px 8px;font-size:12px;border-radius:3px}
.look-page .page :is(input,select,textarea){background-color:var(--k2);border-color:#4e4e4e;color:#dedede}
.look-page .page button:not([role=tab]){background:#424242;border-color:#4e4e4e;color:#dedede}
.look-page .page button:not([role=tab],:disabled):hover{background:#4e4e4e}
.look-page .page button.button-primary,.look-page .page summary.button-primary{background:#378ef0;border-color:#378ef0;color:#fff}
.look-page .page button.button-primary:not(:disabled):hover{background:#4c9bf3}
.look-page .page button.button-danger{color:#ff9a90}
.look-page .page>.studio-tabs{position:absolute;top:0;left:92px;height:36px;border:0;column-gap:2px;align-items:center;overflow:visible}
.look-page .studio-tab{min-height:24px;height:24px;padding:0 8px;border:0;border-radius:3px;font:400 12px/1 Inter,sans-serif;color:#c8c8c8;gap:6px}
.look-page .studio-tab:hover{background:#424242}
.look-page .studio-tab[aria-selected=true]{background:#4e4e4e;color:#fff}
.look-page .studio-tab .studio-tab-count{color:#b2b2b2!important}
.look-page .studio-tab-icon svg,.look-page .studio-tab-icon i{font-size:14px;width:14px;height:14px}
.look-page .panel{background:var(--k);border:1px solid #1e1e1e;border-radius:4px;padding:12px}
.look-page .empty{background:none!important;border:0!important}
.look-page .metric-card{background:var(--k)}
/* Media: folders on the left, details on the right */
.look-page .workspace-content:has(>.library-page){margin-left:200px!important;margin-right:290px!important}
.look-page.ai-on .workspace-content:has(>.library-page){margin-right:400px!important}
.look-page .library-page>.folder-toolbar{position:absolute;top:36px;left:0;bottom:0;width:200px;box-sizing:border-box;background:var(--k);border-right:1px solid #1e1e1e;display:block;overflow:auto;padding:8px}
.look-page .folder-toolbar .folder-breadcrumb{display:block}
.look-page .folder-toolbar .folder-breadcrumb>span{display:none}
.look-page .folder-breadcrumb summary{pointer-events:none;background:none;border:0;padding:4px 6px;color:#fff;font-weight:600}
.look-page .folder-breadcrumb summary>*{display:none}
.look-page .folder-breadcrumb details::details-content{content-visibility:visible!important;display:block!important}
.look-page .folder-toolbar .workspace-popover{position:static;width:auto;max-height:none;overflow:visible;background:none;border:0;box-shadow:none;padding:4px 0}
.look-page .folder-list button{background:none!important;border:0!important;height:26px;font-weight:400}
.look-page .folder-list button:hover{background:#424242!important}
.look-page .folder-list button[aria-pressed=true]{background:#4e4e4e!important;color:#fff}
.look-page .folder-create{border-top:1px solid #444;margin-top:8px;padding-top:8px}
.look-page .folder-create summary{background:none;border:0;color:#c8c8c8}
.look-page .folder-create summary:hover{background:#424242}
.look-page .media-shelf{display:block;background:none;border:0;padding:0}
.look-page .media-shelf .section-heading{display:contents}
.look-page .media-shelf .section-heading>div{display:none}
.look-page .media-shelf .section-heading form{position:absolute;top:6px;right:128px;margin:0}
.look-page .media-shelf .section-heading form button{display:none}
.look-page .media-shelf input[type=search]{width:190px;flex:none}
.look-page .media-grid{grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:6px}
.look-page .page .media-card{background:none!important;border:1px solid transparent!important;padding:6px;border-radius:4px;gap:2px}
.look-page .page .media-card:hover{background:#363636!important}
.look-page .page .media-card[aria-pressed=true]{background:#424242!important;border-color:#378ef0!important}
.look-page .media-card strong{font:400 12px/1.3 Inter,sans-serif;color:#dedede;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.look-page .media-card small{font:400 11px/1.3 Inter,sans-serif;color:#a8a8a8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.look-page .media-preview{background:#1f1f1f;border-radius:2px;margin:0 0 4px;aspect-ratio:1}
.look-page .media-preview :is(img,video){object-fit:contain!important;max-width:100%;min-width:0;min-height:0}
.look-page .library-page::after{content:'Select an item to see its details here.';position:absolute;top:36px;right:0;bottom:0;width:290px;box-sizing:border-box;padding:14px 12px;background:var(--k);border-left:1px solid #1e1e1e;color:#b2b2b2}
.look-page.ai-on .library-page::after,.look-page.ai-on .library-results>.item-actions{display:none!important}
.look-page .library-results>.item-actions{position:absolute;z-index:1;top:36px;right:0;bottom:0;width:290px;box-sizing:border-box;border-width:0 0 0 1px;border-radius:0;overflow:auto;gap:12px}
.look-page .item-actions h2{overflow-wrap:anywhere;color:#fff}
.look-page .item-actions .fields{display:grid;gap:6px;border-top:1px solid #444;padding-top:12px}
/* Settings: a preferences window with its sections on the left */
.look-page .workspace-content:has(>.studio-settings){margin-left:200px!important}
.look-page .studio-settings{max-width:680px}
.look-page .studio-settings>.studio-tabs{top:36px;left:0;bottom:0;height:auto;width:200px;box-sizing:border-box;flex-direction:column;align-items:stretch;row-gap:2px;padding:8px;background:var(--k);border-right:1px solid #1e1e1e}
.look-page .studio-settings .studio-tab{height:28px;flex:none;justify-content:flex-start}
.look-page .studio-modules{max-width:none}
.look-page .module-list{gap:6px}
/* Canvas */
.look-page .canvas-page{display:block;padding:0}
.look-page .workspace-content:has(>.canvas-page){margin-right:290px!important;overflow:hidden}
.look-page.ai-on .workspace-content:has(>.canvas-page){margin-right:400px!important}
.look-page .canvas-document-tools{position:absolute;top:0;left:80px;height:35px;padding:0!important;border:0!important;background:none!important;display:flex;align-items:center}
.look-page .canvas-document-tools .index-intro{display:none}
.look-page .canvas-document-tools .toolbar{flex-wrap:nowrap;align-items:center;gap:6px}
.look-page .canvas-document-tools label{font-size:0;display:block;min-width:0}
.look-page .canvas-document-tools select{width:130px}
.look-page .canvas-document-tools :is(button,summary){white-space:nowrap}
.look-page .canvas-resize{position:relative}
.look-page .canvas-resize>.canvas-commands{position:absolute;top:30px;left:0;z-index:9;background:#2b2b2b;border:1px solid #1e1e1e;border-radius:4px;padding:4px;display:grid;width:160px}
.look-page .canvas-layout{display:block}
.look-page .canvas-space{border:0;border-radius:0;padding:0;background:var(--k2);position:absolute;inset:36px 290px 0 0;display:flex;flex-direction:column}
.look-page.ai-on .canvas-space{right:400px}
.look-page .canvas-stage-tools{background:var(--k);padding:6px 8px;border-bottom:1px solid #1e1e1e;gap:6px}
.look-page .canvas-viewport{flex:1;height:auto!important;min-height:0;background:var(--k2)}
.look-page .canvas-inspector{position:absolute;top:36px;right:0;bottom:0;width:290px;box-sizing:border-box;overflow:auto;border-width:0 0 0 1px;border-radius:0;padding:0}
.look-page.ai-on .canvas-inspector{display:none!important}
/* one nav bar on the far left, full height, on every page */
.studio-shell{margin-left:40px!important;width:calc(100% - 40px)!important}
.studio-shell #trialrail{display:flex!important;position:fixed!important;left:0!important;right:auto!important;top:0!important;bottom:0!important;width:40px!important;border-left:0!important;border-right:1px solid #1e1e1e!important;gap:2px!important;padding:4px 0!important;overflow-y:auto;scrollbar-width:none;z-index:45!important}
#trialrail::-webkit-scrollbar{display:none}
#trialrail button{flex:none}
#trialrail button.cur{background:#4e4e4e;color:#fff;box-shadow:inset 2px 0 0 #378ef0!important}
#trialrail button.on{background:#4e4e4e!important;color:#fff!important;box-shadow:inset 2px 0 0 #378ef0!important}
#trialrail .pages,#trialrail .tools{display:flex;flex-direction:column;align-items:center;gap:2px;flex:none}
#trialrail .tools{margin-top:auto}
#trialrail .pages svg{fill:currentColor;stroke:none}
/* the chat now has the whole right column */
.look-page.ai-on .workspace-content,.look-page.ai-on .workspace-content:has(>.library-page),.look-page.ai-on .workspace-content:has(>.canvas-page){margin-right:360px!important}
.look-page.ai-on .canvas-space{right:360px!important}
.studio-shell.ai-on .studio-assistant.studio-assistant.studio-assistant{right:0!important;border-inline-start:1px solid #1e1e1e!important}
.studio-shell.ai-on iframe{width:calc(100% - 30px)!important}
/* PDFCraft draws its own full-width rows, so Studio's bar gets a row above and the chat sits beside it */
.look-beside .studio-editor{top:32px!important;height:auto!important;bottom:0}
.studio-editor{grid-template-rows:0 minmax(0,1fr)!important}
.look-beside.ai-on .studio-editor-loading{width:calc(100% - 360px)!important}
.look-beside .studio-main{top:0}
.look-beside #lookbar{display:flex}
.look-beside #lookbar button{display:none}
.look-beside #lookbar::after{content:'PDFCraft';font:600 12px/1 Inter,sans-serif;color:#fff;padding:0 8px}
/* PDFCraft's rows need about 900px: at 80% they fit beside the chat, and 450px is the chat's 360 at that size */
.studio-shell.ai-on iframe.studio-editor-frame[data-home]{width:calc(100% - 360px)!important}
iframe.studio-editor-frame[src*=pdfcraft]{zoom:.8}
.studio-shell.ai-on iframe.studio-editor-frame[src*=pdfcraft]{width:calc(100% - 450px)!important}
.look-beside.ai-on iframe.studio-editor-frame{width:calc(100% - 450px)!important}
.studio-editor-missing{grid-area:2/1}
.look-beside.ai-on .studio-assistant.studio-assistant.studio-assistant{top:32px!important}
.look-beside #trialpanel.open{top:32px!important}
/* grouped nav: everything in one run, no gap */
#trialrail .tools{margin-top:0}
/* Modules: a list that opens beside the bar on hover */
#lookmods{position:fixed;left:44px;z-index:80;width:230px;max-height:calc(100vh - 16px);overflow:auto;box-sizing:border-box;background:#2b2b2b;border:1px solid #1e1e1e;border-radius:4px;padding:4px;box-shadow:0 8px 24px rgb(0 0 0/.5);font:400 12px/1 Inter,sans-serif;color:#dedede}
#lookmods::before{content:'';position:fixed;left:36px;width:10px;top:var(--t);height:var(--h)}
#lookmods p{margin:0;padding:8px 10px 6px;color:#a8a8a8;font-size:11px}
#lookmods hr{border:0;border-top:1px solid #444;margin:4px 0}
#lookmods button{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;width:100%;height:30px;padding:0 10px;border-radius:3px;cursor:pointer;white-space:nowrap}
#lookmods button:hover,#lookmods button:focus-visible{background:#378ef0;color:#fff}
#lookmods button.now{background:#4e4e4e;color:#fff}
#lookmods button span{flex:1;overflow:hidden;text-overflow:ellipsis}
#lookmods button small{color:#a8a8a8;font-size:11px}
#lookmods button:hover small{color:#fff}
#lookmods :is(svg,i){width:16px;height:16px;font-size:16px;flex:none}
/* Settings: one list of sections, shared by Appearance, Activity and Memory */
#looksets{position:absolute;top:68px;left:0;bottom:0;width:200px;box-sizing:border-box;padding:8px;background:var(--k);border-right:1px solid #1e1e1e;z-index:4;display:flex;flex-direction:column;gap:2px}
#looksets button,#lookbrand button{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border-radius:3px;font:400 12px/1 Inter,sans-serif;color:#c8c8c8;cursor:pointer}
#looksets button:hover,#lookbrand button:hover{background:#424242}
#looksets button.now,#lookbrand button.now{background:#4e4e4e;color:#fff}
#looksets button:focus-visible,#lookbrand button:focus-visible{outline:1px solid #378ef0}
#looksets :is(svg,i){width:14px;height:14px;font-size:14px;flex:none}
.look-sets .workspace-content{margin-left:200px!important}
.look-sets .studio-settings>.studio-tabs,.look-sets .studio-settings .page-heading-actions{display:none!important}
.look-sets .page-intro h1,.look-brand .page-intro h1{font-size:0!important}
.look-sets .page-intro h1::before{content:'Settings';font:600 12px/1 Inter,sans-serif}
.look-brand .page-intro h1::before{content:'Brand';font:600 12px/1 Inter,sans-serif}
.look-sets .page:not(.studio-settings)>.studio-tabs{left:200px}
/* Brand: Brand Kit and Fonts as tabs of one page */
#lookbrand{position:absolute;top:38px;left:60px;z-index:42;display:flex;gap:2px}
#lookbrand button{height:24px}
.look-brand .page>.studio-tabs{left:232px}
.look-brand .page>.studio-tabs::before{content:'';width:1px;height:16px;background:#4a4a4a;margin-right:8px}
/* one icon size and line weight, like the editor tools */
#trialrail svg.navi{width:17px!important;height:17px!important;fill:none!important;stroke:currentColor!important;stroke-width:1.8!important;stroke-linecap:round;stroke-linejoin:round}
#lookmods :is(svg,i){width:15px;height:15px;font-size:15px}
/* one black: Studio's surfaces take the open editor's own color (base) and a darker one for fields and work areas */
:root{--k:#282828;--k2:#202020}
:root:has(.look-beside){--k:#262628;--k2:#1c1c1e}
.studio-shell:not(.look-page):not(.look-beside)::after{content:'';position:absolute;top:0;right:0;width:420px;height:32px;background:#323232;border-bottom:1px solid #1e1e1e;box-sizing:border-box;z-index:44;pointer-events:none}
/* logo on top of the nav bar, everything else starts at the left edge */
#triallogo{display:none!important}
.studio-shell:not(.look-page):not(.look-beside)::before{content:'';position:absolute;left:0;top:0;width:34px;height:31px;background:#323232;z-index:44;pointer-events:none}
#trialrail .home{width:40px!important;height:32px!important;border-radius:0!important;margin:-4px 0 2px;border-bottom:1px solid #1e1e1e!important;display:grid;place-items:center;flex:none}
#trialrail .home img{width:20px;height:20px;border-radius:4px;display:block}
#lookbar{padding-left:4px!important}

/* Plugins, Agent Plugins, Skills, Connectors, Secrets: full pages in the main area; the chat stays on the right */
.studio-shell.look-panel #trialpanel#trialpanel.open{left:0!important;right:0!important;top:32px!important;bottom:0!important;width:auto!important;height:auto!important;border:0!important;background:none!important;pointer-events:none;z-index:43!important}
.look-panel #trialpanel>*{pointer-events:auto}
.look-panel #trialpanel .p4h{background:var(--k);box-sizing:border-box;color:#fff}
.look-panel #trialpanel .p4h input{width:190px;height:24px;margin:0;font-weight:400}
.look-panel #trialpanel .p4b{background:var(--k2);padding:12px;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:6px;align-content:start}
.look-panel.ai-on #trialpanel .p4b{margin-right:360px}
.look-panel #trialpanel :is(.p4i,.p4g){grid-column:1/-1;margin:0}
.look-panel #trialpanel .p4g{margin-top:10px;color:#dedede;font-weight:600}
.look-panel #trialpanel .p4r{margin:0;padding:8px 10px;min-height:52px;box-sizing:border-box;background:var(--k);border:1px solid #1e1e1e}
.look-panel #lookbar{display:flex!important}
.look-panel #lookbar button{display:flex!important}
.look-panel #lookbar::after{display:none!important}
.look-panel #lookbrand,.studio-shell.look-panel::before,.studio-shell.look-panel::after{display:none!important}
.studio-shell.look-panel.ai-on .studio-assistant.studio-assistant.studio-assistant{top:68px!important}
`;
const addCss = (id, text) => { const e = document.createElement('style'); e.id = id; e.textContent = text; document.head.append(e); };
const editor = () => $$('.studio-editor').find(e => e.dataset.active !== 'false');
const tabs = () => { const e = editor(); return e ? $$('.studio-editor-tabs [role=tab]', e) : []; };
const closePop = () => $('#lookpop')?.remove();

function pop(btn, items) {
  const was = $('#lookpop')?.dataset.for; closePop();
  if (was === btn.textContent) return;
  const p = document.createElement('div'); p.id = 'lookpop'; p.dataset.for = btn.textContent;
  for (const it of items) {
    if (it === '-') { p.append(document.createElement('hr')); continue; }
    if (it[2] === 'off') { const d = document.createElement('button'); d.type = 'button'; d.disabled = true; d.textContent = it[0]; p.append(d); continue; }
    if (!it[1]) { const n = document.createElement('p'); n.textContent = it[0]; p.append(n); continue; }
    const b = document.createElement('button'); b.type = 'button'; b.textContent = it[0]; if (it[2]) b.className = 'now';
    b.onclick = () => { closePop(); it[1](); }; p.append(b);
  }
  const shell = $('.studio-shell'); shell.append(p);
  p.style.left = Math.max(4, Math.min(btn.getBoundingClientRect().left, shell.clientWidth - p.offsetWidth - 8)) + 'px';
}
const navItems = () => [...navs.map(([n, href, match]) => [n, () => visit(href), match(location.pathname)]), '-', ['Settings', () => visit('/settings'), settingsPaths.includes(location.pathname)]];
const text = b => (b.querySelector('.studio-tab-label') || b).textContent.trim() || b.getAttribute('aria-label') || b.title;
const proxy = list => list.filter(b => text(b)).map(b => [text(b), () => b.click(), b.disabled ? 'off' : b.getAttribute('aria-selected') === 'true']);
const orNone = (list, note) => list.length ? list : [[note, null, 'off']];
const tool = label => $('.studio-toolbar button[aria-label="' + label + '"]');
const summary = q => $$(q).map(s => [s.textContent.trim() + '\u2026', () => { s.parentElement.open = true; s.parentElement.querySelector('input')?.focus(); }]);
const menus = {
  File: () => [...proxy($$('.page-heading-actions button')), ...summary('.folder-create>summary,.canvas-new>summary'), ...proxy($$('.canvas-document-tools button').filter(b => !b.closest('details'))), '-', ['Settings\u2026', () => goPath('/settings'), location.pathname === '/settings']],
  Edit: () => orNone(proxy([...$$('.canvas-edit-buttons button'), ...$$('.library-results>.item-actions .button-danger')]), 'Nothing selected to edit'),
  View: () => [...proxy($$('.page>.studio-tabs [role=tab]')), ...$('.page>.studio-tabs') ? ['-'] : [], ['Controls', () => setAi(false), !want], ['AI', () => setAi(true), want]],
  Window: navItems,
  Help: () => [['Search commands\u2026', () => $$('.studio-toolbar button').find(b => /search|command/i.test(b.getAttribute('aria-label') || ''))?.click()], ['Activity', () => goPath('/activity')], ['Memory', () => goPath('/memory')]],
};
let want = true;
const aiNow = () => { const e = tabs(); return e.length > 1 ? e[1].getAttribute('aria-selected') === 'true' : $('.studio-shell')?.dataset.dock === 'true'; };
function setAi(on) {
  want = on; const e = tabs();
  if (e.length > 1) e[on ? 1 : 0].click(); else if (aiNow() !== on) tool('Toggle assistant')?.click();
}
function goPath(path) { closePanel(); history.pushState(history.state, '', path); dispatchEvent(new PopStateEvent('popstate', { state: history.state })); }
function libItems() {
  if (!editor()) return [['Open the Library', () => goPath('/library'), location.pathname === '/library'], ...proxy($$('.library-page .page-heading-actions button'))];
  const e = editor(), sel = $('.studio-editor-documents select', e), save = $('.studio-editor-documents button', e);
  const files = sel ? [...sel.options].filter(o => o.value) : [];
  const open = o => () => {
    closePanel();
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, o.value);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };
  return [['Save to Library', () => save?.click()], '-', ['Open from Library'], ...files.map(o => [o.textContent, open(o)])];
}
function makeBar() {
  const bar = document.createElement('div'); bar.id = 'trialbar';
  for (const n of ['Modules \u25be', 'Library \u25be', 'Controls', 'AI']) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = n; bar.append(b);
  }
  const [m, l, c, a] = bar.children;
  m.onclick = () => { void loadCatalog(); pop(m, [...modulePages().map(a => [a.getAttribute('aria-label'), () => visit(a.getAttribute('href')), a.getAttribute('href') === location.pathname]), '-', ['Get more modules', () => visit('/modules')]]); };
  l.onclick = () => pop(l, libItems());
  c.onclick = () => { closePop(); setAi(false); };
  a.onclick = () => { closePop(); setAi(true); };
  const left = document.createElement('div'); left.id = 'lookbar';
  for (const n in menus) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.onclick = () => pop(b, menus[n]());
    b.onmouseenter = () => { if ($('#lookpop') && $('#lookpop').dataset.for !== n && menus[$('#lookpop').dataset.for]) pop(b, menus[n]()); };
    left.append(b);
  }
  $('.studio-shell').append(left, bar);
}
function chatParts() {
(()=>{document.getElementById('trial3')?.remove();document.querySelectorAll('.t3').forEach(e=>e.remove());const s=document.createElement('style');s.id='trial3';const A='.studio-shell.ai-on .studio-assistant.studio-assistant';s.textContent=`
.studio-shell.ai-on iframe{width:calc(100% - 70px)!important}
.studio-shell.ai-on .studio-main{background:var(--k)}
${A}{--bg:var(--k);--surface:var(--k);--surface-2:var(--k2);--surface-3:#424242;--fg:#dedede;--muted:#b2b2b2;--border:#1e1e1e;--border-strong:#4e4e4e;--accent-text:#378ef0;--accent-dim:#2b4a6e;--focus-ring:#378ef0;--font-ui:Inter,sans-serif;--jini-font-sans:Inter,sans-serif;color-scheme:dark;width:360px!important;background:var(--k)!important;border:0!important;border-inline-start:1px solid #1e1e1e!important;border-radius:0!important;font:12px/1.5 Inter,sans-serif;color:#dedede}
${A} .jini-chat-pane{--jini-chat-bg:var(--k);--jini-chat-panel:var(--k);--jini-chat-text:#dedede;--jini-chat-text-strong:#fff;--jini-chat-muted:#b2b2b2;--jini-chat-faint:#b2b2b2;--jini-chat-border:#1e1e1e;--jini-chat-border-soft:#1e1e1e;--jini-chat-border-strong:#4e4e4e;--jini-chat-subtle:var(--k2);--jini-chat-accent:#378ef0;--jini-chat-font-body:Inter,sans-serif;background:var(--k)!important;border-radius:0!important}
${A} :is(.jini-message-list,.jini-chat-pane__body,.jini-chat-pane__controls,.studio-chat-top){background:var(--k)!important}
${A} .jini-message-list,${A} .jini-message-list :is(p,li,td,th){font-size:12px!important;line-height:1.55!important}
${A} .jini-message-list code{font-size:11px!important;background:#242424!important;border:0!important;color:#dedede!important;border-radius:3px}
${A} .sanaa-chat-header{height:36px;min-height:36px;padding:0 6px 0 12px!important;background:var(--k)!important;border:0!important;border-bottom:1px solid #1e1e1e!important;border-radius:0!important;gap:2px}
${A} .sanaa-chat-header :is(.jini-chat-pane__title,.jini-conv-title-button){font:600 12px Inter,sans-serif!important;color:#dedede!important;letter-spacing:0!important}
${A} .sanaa-chat-header :is(.jini-assistant-dock-icon-button,.jini-conv-trigger){width:26px!important;height:26px!important;padding:0!important;border:0!important;background:transparent!important;color:#c8c8c8!important;border-radius:3px!important}
${A} .sanaa-chat-header :is(.jini-assistant-dock-icon-button,.jini-conv-trigger):hover{background:#424242!important}
${A} .jini-chat-pane__controls{padding:0 12px 12px!important}
${A} .jini-composer{position:relative;background:var(--k2)!important;border:1px solid #4e4e4e!important;border-radius:6px!important;padding:0!important;box-shadow:none!important}
${A} .jini-composer:focus-within{border-color:#378ef0!important}
${A} .jini-composer-input{min-height:84px!important;padding:12px!important;font:12px/1.5 Inter,sans-serif!important;background:transparent!important;color:#dedede!important;border:0!important}
${A} .jini-composer-input::placeholder{color:#8f8f8f!important}
${A} .jini-composer-footer{min-height:38px!important;padding:4px 6px 4px 94px!important;border-top:1px solid #3a3a3a!important;background:transparent!important}
${A} .jini-composer-leading{position:absolute!important;left:62px;bottom:5px;width:28px;height:28px;padding:0!important;margin:0!important;border:0!important;background:none!important;z-index:2;display:grid;place-items:center;overflow:visible}
${A} .jini-composer-leading *{color:#c8c8c8!important}
${A} .jini-composer-leading button{width:28px!important;height:28px!important;min-height:0!important;padding:0!important;border:0!important;background:none!important}
${A} .jini-runtime-picker{display:flex;align-items:center;gap:2px}
${A} .jini-runtime-trigger{order:1}
${A} .jini-runtime-dropup-trigger--effort{order:3}
${A} :is(.jini-runtime-dropup-trigger,.t3model){font:12px Inter,sans-serif!important;color:#dedede!important;background:none!important;border:0!important;height:26px;padding:0 4px!important;border-radius:3px;display:inline-flex;align-items:center;gap:2px}
${A} :is(.jini-runtime-dropup-trigger,.t3model,.t3btn:not(:disabled)):hover{background:#424242!important}
.t3model{order:2}
.t3btn{position:absolute;bottom:5px;width:28px;height:28px;border:0;background:none;color:#c8c8c8;border-radius:3px;display:grid;place-items:center;font-size:16px;padding:0;z-index:2}
${A} .jini-composer-send{width:26px!important;height:26px!important;border-radius:3px!important}
${A} .jini-message-user>.jini-message-content{background:#424242!important;border:0!important;border-radius:6px!important;color:#dedede!important}
${A} .jini-message-list__jump-btn{background:#424242!important;color:#dedede!important;border:1px solid #1e1e1e!important;width:28px!important;height:28px!important}`;document.head.append(s);const c=document.querySelector('.studio-assistant .jini-composer');const b=(icon,label,left)=>{const e=document.createElement('button');e.type='button';e.className='t3 t3btn';e.title=label;e.setAttribute('aria-label',label);e.style.left=left+'px';const i=document.createElement('i');i.className=icon;e.append(i);c.append(e)};b('ri-add-line','Add files, plugins or skills',4);b('ri-folder-line','Choose a folder',33);const p=c.querySelector('.jini-runtime-picker');const m=document.createElement('button');m.type='button';m.className='t3 t3model';m.append('Sonnet ');const i=document.createElement('i');i.className='ri-arrow-down-s-line';m.append(i);p.append(m);return 'ok'})();
document.getElementById('trial3').textContent+=`
.studio-shell.ai-on :is(.studio-main,.studio-editor,.studio-editor>*){background-color:var(--k)!important}
.studio-shell.ai-on .studio-main::after{content:'';position:absolute;top:32px;right:0;width:70px;height:1px;background:#1e1e1e}
.studio-shell.ai-on .studio-turn-model{font-size:11px!important;color:#b2b2b2!important}`;
$$('.studio-assistant .t3[title]').forEach(b => window.__lookTip?.(b, 'top'));
}
function up() {
down(); addCss('trial', css); addCss('lookpages', pagesCss); addCss('lookmenu', menuCss); makeBar();
{
document.getElementById('trial2')?.remove(); document.getElementById('trialrail')?.remove(); document.getElementById('trialpanel')?.remove();
const st=document.createElement('style'); st.id='trial2'; st.textContent=`
#trialbar{gap:0!important}
#trialbar button{font:400 12px/1 Inter,sans-serif!important;letter-spacing:0!important;color:#dedede!important;background:transparent!important;border:0!important;border-radius:3px!important;height:24px!important;min-height:0!important;padding:0 8px!important;margin:0!important;box-shadow:none!important}
#trialbar button:hover{background:#424242!important}
#trialbar button.on{background:#378ef0!important;color:#fff!important}
.ai-on .studio-assistant[data-placement=editor]{right:40px!important}
#trialrail{display:none;position:absolute;right:0;top:68px;bottom:0;width:40px;z-index:30;background:var(--k);border-left:1px solid #1e1e1e;flex-direction:column;align-items:center;gap:4px;padding-top:6px;box-sizing:border-box}
.ai-on #trialrail{display:flex}
#trialrail button{width:30px;height:30px;min-height:0;padding:0;border:0;border-radius:3px;background:transparent;color:#c8c8c8;display:grid;place-items:center;box-shadow:none}
#trialrail button:hover{background:#424242}
#trialrail button.on{background:#4e4e4e;color:#fff}
#trialrail svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
#trialpanel{display:none;position:absolute;right:40px;top:68px;bottom:0;width:290px;z-index:31;background:var(--k);color:#dedede;font:400 12px/1.45 Inter,sans-serif;padding:12px;box-sizing:border-box;border-left:1px solid #1e1e1e}
.ai-on #trialpanel.open{display:block}
#trialpanel h3{font:600 12px/1 Inter,sans-serif;margin:0 0 12px;color:#fff}
#trialpanel p{margin:0 0 12px;color:#b2b2b2}
#trialpanel .row{display:flex;justify-content:space-between;align-items:center;padding:8px;border-radius:3px;background:var(--k2);margin-bottom:12px}
#trialpanel .btn{color:#fff;background:#378ef0;border-radius:3px;padding:4px 8px}`; document.head.append(st);
const shell=document.querySelector('.studio-shell'), ai=[...document.querySelectorAll('#trialbar button')].find(b=>b.textContent.trim()==='AI');
const ic={Chat:'<path d="M2.5 3h11v8h-6l-3 2.5V11h-2z"/>',Plugins:'<path d="M6 2v3M10 2v3M4 5h8v3a4 4 0 0 1-8 0zM8 12v2"/>',Skills:'<path d="M8 2l1.6 4.4L14 8l-4.4 1.6L8 14l-1.6-4.4L2 8l4.4-1.6z"/>',Connections:'<path d="M6.5 9.5l3-3M7 4.5l1-1a3 3 0 0 1 4.500 4.500l-1 1M9 11.500l-1 1a3 3 0 0 1-4.500-4.500l1-1"/>',History:'<circle cx="8" cy="8" r="5.500"/><path d="M8 5v3l2 1.500"/>'};
const tx={Plugins:'<h3>Plugins</h3><div class="row"><span>FFmpeg video</span><span class="btn">Attach</span></div><p>Sketch only. Installed plugins would be listed here, with a button to add more.</p>',Skills:'<h3>Skills</h3><p>Sketch only. Your installed skills would be listed here, each with Attach.</p>',Connections:'<h3>Connections</h3><p>Sketch only. Connected tool servers would be listed here.</p>',History:'<h3>History</h3><p>Sketch only. Past chats would be listed here.</p>'};
const rail=document.createElement('div'); rail.id='trialrail'; const panel=document.createElement('div'); panel.id='trialpanel';
for(const n in ic){const b=document.createElement('button'); b.type='button'; b.title=n; b.setAttribute('aria-label',n); b.innerHTML='<svg viewBox="0 0 16 16">'+ic[n]+'</svg>'; if(n==='Chat')b.className='on'; b.onclick=()=>{rail.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b)); panel.classList.toggle('open',n!=='Chat'); panel.innerHTML=tx[n]||''}; rail.append(b)}
shell.append(rail,panel);
 
}
(()=>{document.getElementById('triallogo')?.remove();const src=document.querySelector('.studio-sidebar img');if(!src)return 'no logo image';const d=document.createElement('div');d.id='triallogo';d.style.cssText='position:absolute;left:4px;top:2px;width:30px;height:28px;background:var(--k);display:grid;place-items:center;pointer-events:none;z-index:50';const i=new Image();i.src=src.src;i.alt='Sanaa Studio';i.style.cssText='width:20px;height:20px;border-radius:4px;display:block';d.append(i);document.querySelector('.studio-shell').append(d);return 'ok '+src.naturalWidth})();
(()=>{
document.querySelectorAll('#trial4,#trialtip').forEach(e=>e.remove());
const st=document.createElement('style');st.id='trial4';st.textContent=`
#trialpanel.open{left:auto!important;right:40px!important;width:360px!important;box-sizing:border-box;border-left:1px solid #1e1e1e;padding:0!important;display:flex!important;flex-direction:column;overflow:hidden;font:12px/1.45 Inter,sans-serif;color:#dedede}
#trialpanel .p4h{height:36px;flex:none;display:flex;align-items:center;gap:6px;padding:0 8px 0 12px;border-bottom:1px solid #1e1e1e;font-weight:600}
#trialpanel .p4h span{flex:1}
#trialpanel .p4b{flex:1;overflow:auto;padding:10px 12px 16px}
#trialpanel .p4i{color:#b2b2b2;margin:0 0 10px;font-size:12px}
#trialpanel input{width:100%;box-sizing:border-box;height:28px;background:var(--k2);border:1px solid #4e4e4e;border-radius:4px;color:#dedede;font:inherit;padding:0 8px;margin:0 0 12px;outline:none}
#trialpanel input:focus{border-color:#378ef0}
#trialpanel .p4g{color:#b2b2b2;font-size:11px;margin:12px 0 4px}
#trialpanel .p4r{display:flex;align-items:center;gap:10px;min-height:44px;padding:4px 6px;margin:0 -6px;border-radius:4px}
#trialpanel .p4r:hover{background:#3a3a3a}
#trialpanel .p4r .ic{width:26px;height:26px;flex:none;border-radius:4px;background:#424242;display:grid;place-items:center;color:#dedede;font-weight:600;font-size:11px}
#trialpanel .p4r .tx{flex:1;min-width:0}
#trialpanel .p4r .tx b{display:block;font-weight:500}
#trialpanel .p4r .tx i{display:block;font-style:normal;color:#b2b2b2;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#trialpanel button{height:24px;padding:0 8px;border-radius:3px;border:1px solid #4e4e4e;background:transparent;color:#dedede;font:inherit;cursor:pointer;flex:none}
#trialpanel button:hover{background:#424242}
#trialpanel button.pr{background:#378ef0;border-color:#378ef0;color:#fff}
#trialpanel button.on{color:#7db8f7;border-color:#378ef0}
#trialrail button:focus-visible,#trialpanel button:focus-visible{outline:1px solid #378ef0!important;outline-offset:0!important;box-shadow:none!important}
#trialrail button:focus{box-shadow:none!important}
#trialrail hr{width:20px;border:0;border-top:1px solid #4a4a4a;margin:4px auto;flex:none}
#trialrail .sp{flex:1}
#trialtip{position:fixed;z-index:99;background:#1a1a1a;color:#dedede;border:1px solid #4a4a4a;border-radius:3px;padding:4px 8px;font:12px/1.3 Inter,sans-serif;pointer-events:none;white-space:nowrap;display:none}
`;document.head.append(st);
const rail=document.querySelector('#trialrail'),panel=document.querySelector('#trialpanel');
const old=[...rail.querySelectorAll('button')].map(b=>b.innerHTML);
const sv=d=>'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+d+'</svg>';
const I={Chat:old[0],History:old[4],Plugins:old[1],'Agent Plugins':sv('<rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 8V4M9 13h.01M15 13h.01M2 13v2M22 13v2"/>'),Skills:old[2],Connectors:old[3],Secrets:sv('<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3"/>')};
const row=(ic,n,d,b,c='')=>'<div class="p4r"><div class="ic">'+ic+'</div><div class="tx"><b>'+n+'</b><i>'+d+'</i></div><button type="button" class="'+c+'">'+b+'</button></div>';
const P={
History:['','Your past chats.','Search chats',row('1','Photo edits on mountain','Today','Open')+row('2','Video captions','Yesterday','Open')],
Plugins:['Add','Plugins add features to Studio itself.','Search plugins','<div class="p4g">Installed</div>'+row('E1','Example plugin','What it adds to Studio','Manage')+'<div class="p4g">Available</div>'+row('E2','Another plugin','What it adds to Studio','Install')],
'Agent Plugins':['Add','Agent plugins give the AI new tools and know-how.','Search agent plugins','<div class="p4g">Installed</div>'+row('FF','FFmpeg','Convert and edit video','Attach')+'<div class="p4g">Available</div>'+row('YT','YouTube','Publish and manage videos','Install')],
Skills:['Add','Skills are saved instructions. Attach one to use it in this chat.','Search skills',row('S1','Product photo cleanup','Even light, white background','Attach')+row('S2','Social media sizes','Export one image in every size','Attached','on')+row('S3','Film look','Warm, soft contrast','Attach')],
Connectors:['Add','Connect outside services so the AI can use them.','Search connectors','<div class="p4g">Connected</div>'+row('GD','Google Drive','Signed in','Manage')+'<div class="p4g">Available</div>'+row('HF','Higgsfield','Generate images and video','Connect')+row('CV','Canva','Open and export designs','Connect')],
Secrets:['Add key','Keys stay on this Mac, encrypted. The AI can use a key but never sees it.','Search keys',row('HF','Higgsfield','Ends in 4f2a','Replace')+row('EL','ElevenLabs','Ends in 91bc','Replace')+row('+','Custom key','Any name and value','Add')]};
const tip=document.createElement('div');tip.id='trialtip';document.body.append(tip);
const addTip=(b,side)=>{const n=b.getAttribute('title')||b.getAttribute('aria-label');if(!n)return;b.removeAttribute('title');b.setAttribute('aria-label',n);const show=()=>{tip.textContent=n;tip.style.display='block';const r=b.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;if(side==='right'){tip.style.left=(r.right+8)+'px';tip.style.top=(r.top+r.height/2-h/2)+'px'}else if(side==='left'){tip.style.left=(r.left-w-8)+'px';tip.style.top=(r.top+r.height/2-h/2)+'px'}else{tip.style.left=Math.max(4,Math.min(innerWidth-w-4,r.left+r.width/2-w/2))+'px';tip.style.top=(r.top-h-6)+'px'}};const hide=()=>{tip.style.display='none'};b.addEventListener('mouseenter',show);b.addEventListener('mouseleave',hide);b.addEventListener('focus',()=>{if(b.matches(':focus-visible'))show()});b.addEventListener('blur',hide);b.addEventListener('click',hide)};
rail.replaceChildren();
const go=n=>{rail.querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b.getAttribute('aria-label')===n)});if(n==='Chat'){panel.classList.remove('open');panel.style.display='none';return}panel.style.display='';const [a,i,s,l]=P[n];panel.innerHTML='<div class="p4h"><span>'+n+'</span>'+'<input placeholder="'+s+'" aria-label="'+s+'">'+(a?'<button type="button" class="pr">'+a+'</button>':'')+'</div><div class="p4b"><p class="p4i">'+i+'</p>'+l+'</div>';panel.classList.add('open')};
for(const n of ['Plugins','Agent Plugins','Skills','Connectors','Secrets']){if(n==='-'){rail.append(document.createElement('hr'));continue}const b=document.createElement('button');b.type='button';b.setAttribute('aria-label',n);b.innerHTML=I[n];b.onclick=()=>go(n);addTip(b,'right');rail.append(b)}
document.querySelectorAll('.studio-assistant .t3 [title],.studio-assistant .t3[title]').forEach(b=>addTip(b,'top'));
go('Chat');window.__lookTip=addTip;window.__lookGo=go;return 'ok '+rail.children.length})();
{
const bs=[...document.querySelectorAll('#trialrail button')];const sizes=bs.map(b=>{const s=b.querySelector('svg');return b.getAttribute('aria-label')+' '+Math.round(s.getBoundingClientRect().width)+' '+s.getAttribute('viewBox')});const k=bs.find(b=>b.getAttribute('aria-label')==='Secrets').querySelector('svg');k.innerHTML='<circle cx="7.5" cy="15.5" r="5"/><path d="M11 12L21 2M16 7l4 4"/>';const a=bs.find(b=>b.getAttribute('aria-label')==='Agent Plugins').querySelector('svg');a.innerHTML='<rect x="3" y="8" width="18" height="13" rx="3"/><path d="M12 8V3M8.5 14h.01M15.5 14h.01"/>';[k,a].forEach(s=>{s.setAttribute('width','16');s.setAttribute('height','16');s.style.width='16px';s.style.height='16px'});const obs=new MutationObserver(()=>{document.querySelectorAll('#trialpanel .p4r').forEach(r=>{const t=r.querySelector('i');if(t&&t.textContent==='Ends in 4f2a'&&r.querySelector('b').textContent==='Higgsfield'){r.querySelector('b').textContent='Google Gemini';r.querySelector('.ic').textContent='GG'}})});obs.observe(document.querySelector('#trialpanel'),{childList:true,subtree:true});
}
}
function down() {
  closePop(); ids.forEach(i => document.getElementById(i)?.remove());
  $$('.t3').forEach(e => e.remove()); $('.studio-shell')?.classList.remove('ai-on');
}
const settingsPaths = ['/settings', '/appearance', '/activity', '/memory'], brandPaths = ['/brand', '/fonts'];
const link = href => $('.studio-nav-group a[href="' + href + '"]');
let panelPath = '';
const panelOpen = () => Boolean($('#trialpanel.open'));
const closePanel = () => { if (panelOpen()) window.__lookGo?.('Chat'); };
const visit = href => { closePanel(); closePop(); closeMods(); const a = link(href); if (a) a.click(); else goPath(href); };
const iconOf = e => e?.querySelector('svg,i')?.cloneNode(true) || document.createElement('i');
/** The bar's own page buttons: name, where it goes, which pages light it up, and whose icon it borrows. */
const navs = [
  ['Media', '/library', p => p === '/library'],
  ['Canvas', '/canvas', p => p === '/canvas'],
  ['Video', '/video', p => p === '/video' || p.startsWith('/project')],
  ['Brand', '/brand', p => brandPaths.includes(p)],
  ['Modules', '/modules', p => p.startsWith('/modules')],
];
const dot = (x, y) => '<circle cx="' + x + '" cy="' + y + '" r="1" fill="currentColor" stroke="none"/>';
const railIcons = {
  Media: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  Canvas: '<path d="M22 6H2M22 18H2M6 2v20M18 2v20"/>',
  Video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 13 5.2 3.4a.5.5 0 0 0 .8-.4V8a.5.5 0 0 0-.8-.4L16 11"/>',
  Brand: '<path d="M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-2.2a1.8 1.8 0 0 0-1.4 2.9A1.9 1.9 0 0 1 13 22z"/>' + dot(7.5, 12.5) + dot(9.5, 7.5) + dot(14.5, 6.8) + dot(17.8, 10.8),
  Modules: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><path d="M17.5 3v7M14 6.5h7"/>',
  Chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  Plugins: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"/>',
  'Agent Plugins': '<path d="M12 8V4H8"/><rect x="4" y="8" width="16" height="12" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>',
  Skills: '<path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3z"/>',
  Connectors: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.8-1.7"/>',
  Secrets: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  Settings: '<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.2a2 2 0 0 1-2 0l-.2 0a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.6a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2 0a2 2 0 0 1 2 0l.4.2a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.2a2 2 0 0 1 2 0l.2 0a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.6a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2 0a2 2 0 0 1-2 0l-.4-.2a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
};
function drawIcons(rail) {
  for (const b of $$('button', rail)) {
    const d = railIcons[b.getAttribute('aria-label')];
    if (d) b.innerHTML = '<svg class="navi" viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
  }
}
function railButton(name, icon, click) {
  const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', name); b.append(icon); b.onclick = click;
  return b;
}
function navBar() {
  const rail = $('#trialrail');
  if (!rail || !link('/library') || !$('.studio-modules-trigger')) return;
  if (!$('.pages', rail)) {
    const tools = document.createElement('div'), pages = document.createElement('div'), last = document.createElement('div');
    tools.className = 'tools'; pages.className = 'pages'; last.className = 'pages'; tools.append(...rail.childNodes);
    for (const b of $$('button', tools)) b.addEventListener('click', () => { closePop(); closeMods(); panelPath = location.pathname; safe(); });
    for (const [name, href] of navs) {
      const mods = name === 'Modules', b = railButton(name, iconOf(mods ? $('.studio-modules-menu') : link(href)), () => visit(href));
      b.dataset.nav = name; pages.append(b);
      if (mods) hoverMods(b); else window.__lookTip?.(b, 'right');
    }
    const set = railButton('Settings', iconOf(link('/settings')), () => visit('/settings')); set.dataset.nav = 'Settings'; window.__lookTip?.(set, 'right');
    const rule = () => document.createElement('hr');
    const src = $('.studio-sidebar img'), home = document.createElement('div'), logo = new Image(); home.className = 'home'; logo.alt = 'Sanaa Studio'; if (src) logo.src = src.src; home.append(logo);
    last.append(set); rail.append(home, pages, rule(), tools, rule(), last); drawIcons(rail);
  }
  const p = location.pathname;
  for (const [name, , match] of navs) $('[data-nav="' + name + '"]', rail).classList.toggle('cur', !panelOpen() && match(p));
  $('[data-nav="Settings"]', rail).classList.toggle('cur', !panelOpen() && settingsPaths.includes(p));
}
/* Modules list */
let catalog = [], catalogAt = 0, modTimer = 0;
function loadCatalog() {
  if (Date.now() - catalogAt < 3000) return Promise.resolve();
  catalogAt = Date.now();
  return fetch('/api/modules').then(r => r.ok ? r.json() : Promise.reject(new Error('modules ' + r.status))).then(items => { catalog = items; }).catch(e => console.error('look', e));
}
const modulePages = () => $$('.studio-nav-group a').filter(a => a.getAttribute('href').startsWith('/modules/'));
const size = m => m.engine?.sizeBytes ? Math.round(m.engine.sizeBytes / 1e6) + ' MB' : '';
const openModule = id => { visit('/modules'); setTimeout(() => { location.hash = id; }, 150); };
function modItems() {
  const pages = modulePages(), missing = catalog.filter(m => !m.installed);
  return [['Installed'], ...pages.map(a => [a.getAttribute('aria-label'), () => visit(a.getAttribute('href')), a.getAttribute('href') === location.pathname, iconOf(a)]),
    ...pages.length ? [] : [['Nothing installed yet']],
    ...missing.length ? ['-', ['Not installed'], ...missing.map(m => [m.label, () => openModule(m.id), false, null, size(m)])] : [],
    '-', ['Manage modules\u2026', () => visit('/modules')]];
}
function closeMods() { clearTimeout(modTimer); $('#lookmods')?.remove(); }
function openMods(b) {
  clearTimeout(modTimer); closePop(); $('#lookmods')?.remove();
  const m = document.createElement('div'); m.id = 'lookmods'; m.setAttribute('role', 'menu'); m.setAttribute('aria-label', 'Modules');
  for (const it of modItems()) {
    if (it === '-') { m.append(document.createElement('hr')); continue; }
    if (!it[1]) { const n = document.createElement('p'); n.textContent = it[0]; m.append(n); continue; }
    const e = document.createElement('button'), s = document.createElement('span'); e.type = 'button'; e.setAttribute('role', 'menuitem');
    s.textContent = it[0]; if (it[3]) e.append(it[3]); e.append(s); if (it[2]) e.className = 'now';
    if (it[4]) { const z = document.createElement('small'); z.textContent = it[4]; e.append(z); }
    e.onclick = it[1]; m.append(e);
  }
  m.onmouseenter = () => clearTimeout(modTimer); m.onmouseleave = () => leaveMods();
  document.body.append(m);
  const r = b.getBoundingClientRect(); m.style.top = Math.max(8, Math.min(r.top, innerHeight - m.offsetHeight - 8)) + 'px';
}
function leaveMods() { clearTimeout(modTimer); modTimer = setTimeout(closeMods, 250); }
function hoverMods(b) {
  b.setAttribute('aria-haspopup', 'menu');
  const open = () => { openMods(b); void loadCatalog().then(() => { if ($('#lookmods') && !$('#lookmods').contains(document.activeElement)) openMods(b); }); };
  b.onmouseenter = () => { clearTimeout(modTimer); modTimer = setTimeout(open, 80); };
  b.onmouseleave = leaveMods;
  b.onkeydown = e => { if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); open(); $('#lookmods button')?.focus(); } };
}
/* Settings and Brand: several pages under one button */
const later = [['Appearance', '/appearance'], ['Activity', '/activity'], ['Memory', '/memory']];
let wantSet = '';
function openSection(i) {
  if (location.pathname === '/settings') { $$('.studio-settings>.studio-tabs [role=tab]')[i]?.click(); return; }
  wantSet = String(i); visit('/settings');
}
const sectionTabs = ['Chat runtimes', 'Local access', 'Privacy', 'Storage'];
const sectionIcons = [];
function groups(shell) {
  const p = location.pathname, sets = settingsPaths.includes(p), brand = brandPaths.includes(p);
  shell.classList.toggle('look-sets', sets); shell.classList.toggle('look-brand', brand);
  if (!sets) $('#looksets')?.remove(); if (!brand) $('#lookbrand')?.remove();
  const native = $$('.studio-settings>.studio-tabs [role=tab]');
  if (native.length) {
    native.forEach((b, i) => { sectionIcons[i] ??= iconOf(b); });
    if (wantSet) { const i = Number(wantSet); wantSet = ''; native[i]?.click(); }
  }
  if (sets) {
    let s = $('#looksets');
    if (!s || (native.length && s.dataset.icons !== '1')) {
      s?.remove(); s = document.createElement('div'); s.id = 'looksets'; s.setAttribute('role', 'navigation'); s.setAttribute('aria-label', 'Settings sections'); if (native.length) s.dataset.icons = '1';
      const add = (name, icon, click) => { const b = document.createElement('button'); b.type = 'button'; if (icon) b.append(icon.cloneNode(true)); b.append(name); b.dataset.name = name; b.onclick = click; s.append(b); };
      sectionTabs.forEach((n, i) => add(n, sectionIcons[i], () => openSection(i)));
      for (const [n, href] of later) add(n, iconOf(link(href)), () => visit(href));
      shell.append(s);
    }
    const cur = p === '/settings' ? sectionTabs[native.findIndex(b => b.getAttribute('aria-selected') === 'true')] : later.find(l => l[1] === p)?.[0];
    for (const b of s.children) { b.classList.toggle('now', b.dataset.name === cur); if (b.dataset.name === cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  }
  if (brand) {
    let s = $('#lookbrand');
    if (!s) {
      s = document.createElement('div'); s.id = 'lookbrand';
      for (const [n, href] of [['Brand Kit', '/brand'], ['Fonts', '/fonts']]) { const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.dataset.href = href; b.onclick = () => visit(href); s.append(b); }
      shell.append(s);
    }
    for (const b of s.children) b.classList.toggle('now', b.dataset.href === p);
  }
}

/* PhotoCraft's Home needs the space beside the chat; with a picture open the chat covers its Controls column.
   The page says nothing about it, so look at two dots of the left edge right after it draws. */
const HOME = 40;
function watchHome(frame) {
  const w = frame.contentWindow, c = w && w.document.getElementById('photocraft_canvas');
  if (!c || w.lookHome) return;
  w.lookHome = true;
  const o = document.createElement('canvas'); o.width = 1; o.height = 60;
  const x = o.getContext('2d', { willReadFrequently: true }), ask = w.requestAnimationFrame.bind(w);
  let home = false, until = Date.now() + 20000;
  const soon = e => { if (e.type !== 'pointerdown' || e.clientY < 110) until = Date.now() + 2000; };
  for (const k of ['pointerdown', 'keydown', 'drop']) w.addEventListener(k, soon, true);
  const read = () => {
    const k = c.width / c.clientWidth;
    x.drawImage(c, 10 * k, 47 * k, k, 60 * k, 0, 0, 1, 60);
    const at = y => [...x.getImageData(0, y, 1, 1).data];
    const dots = [at(3), at(58)];
    if (dots.some(d => d[3] === 0)) return;
    home = dots.every(d => d.slice(0, 3).every(v => Math.abs(v - HOME) < 4));
    frame.toggleAttribute('data-home', home);
  };
  w.requestAnimationFrame = cb => ask(t => { cb(t); if (home || Date.now() < until) try { read(); } catch (e) { /* not drawn yet */ } });
}
let live = false, path = '', since = 0;
function tick() {
  const shell = $('.studio-shell'), root = document.documentElement;
  if (!shell) return;
  root.classList.add('look');
  if (!live || !$('#trialbar')) { live = true; up(); }
  const inEditor = /\/editor$/.test(location.pathname) && tabs().length > 1;
  const beside = location.pathname.startsWith('/modules/pdfcraft/editor');
  if (panelOpen() && panelPath !== location.pathname) closePanel();
  shell.classList.toggle('look-panel', panelOpen());
  shell.classList.toggle('look-page', !inEditor && !beside); shell.classList.toggle('look-beside', beside); navBar(); groups(shell);
  if (path !== location.pathname + inEditor) { path = location.pathname + inEditor; since = Date.now(); }
  if (Date.now() - since < 1500) { if (aiNow() !== want) setAi(want); } else want = aiNow();
  const on = aiNow(), [, , c, a] = $('#trialbar').children;
  shell.classList.toggle('ai-on', on); c.className = on ? '' : 'on'; a.className = on ? 'on' : '';
  for (const s of $$('.media-card small')) if (/VND\.ADOBE\.PHOTOSHOP/.test(s.textContent)) s.firstChild.nodeValue = 'PSD';
  for (const f of $$('iframe.studio-editor-frame[src*=photocraft]')) watchHome(f);
  if ($('.studio-assistant .jini-composer .jini-runtime-picker') && !$('.studio-assistant .jini-composer .t3btn')) chatParts();
}
document.addEventListener('pointerdown', e => { if (!e.target.closest?.('#lookpop,#trialbar,#lookbar')) closePop(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closePop(); closeMods(); } });
document.addEventListener('pointerdown', e => { if (!e.target.closest?.('#lookmods,[data-nav="Modules"]')) closeMods(); });
addEventListener('blur', closePop);
const safe = () => { try { tick(); } catch (e) { console.error('look', e); } };
let due = 0;
new MutationObserver(() => { if (!due) due = requestAnimationFrame(() => { due = 0; safe(); }); }).observe(document.body, { childList: true, subtree: true });
setInterval(safe, 250); safe();
})();
