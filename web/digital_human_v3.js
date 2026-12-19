import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { installDirectorTools } from "./digital_human_v3_tools.js";
import { referenceImages, isReferenceGlobal, setReferenceGlobal, removeReferenceImage } from "./digital_human_v3_references.js";

if (!document.querySelector("link[data-xiantu-dhv3-fresh-style]")) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
link.href = new URL("./digital_human_v3.css?v=20261125-per-image-global2", import.meta.url).href;
    link.dataset.xiantuDhv3FreshStyle = "1";
    document.head.append(link);
}

const NODE = "XiantuDigitalHumanStudioV3";
const MEDIA_NODE = "XiantuDigitalHumanMediaV3";
function newStudioId(){
    if(typeof globalThis.crypto?.randomUUID==="function")return globalThis.crypto.randomUUID();
    const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]&15)|64;
    bytes[8]=(bytes[8]&63)|128;
    return Array.from(bytes,(v,i)=>([4,6,8,10].includes(i)?"-":"")+v.toString(16).padStart(2,"0")).join("");
}
function inputNodes(graph,key){
    return Object.values(graph[key]?.inputs||{}).filter(value=>Array.isArray(value)&&value.length===2&&
        Number.isInteger(value[1])&&Object.hasOwn(graph,String(value[0]))).map(value=>String(value[0]));
}
function studioOwners(graph,output){
    const todo=[String(output)],seen=new Set(),owners=new Set();
    while(todo.length){
        const key=todo.pop();
        if(seen.has(key))continue;
        if([NODE,MEDIA_NODE].includes(graph[key]?.class_type))owners.add(key);
        seen.add(key);
        todo.push(...inputNodes(graph,key));
    }
    return owners;
}
function studioPrompt(graphPrompt,owner,projectId,index,shot){
    const graph=graphPrompt.output,id=String(owner),spec=graph[id];
    if(![NODE,MEDIA_NODE].includes(spec?.class_type))throw new Error("当前数字人节点不在提交画布中");
    const keep=new Set(Object.keys(graph).filter(key=>studioOwners(graph,key).has(id)));
    for(const key of keep)for(const dep of inputNodes(graph,key))keep.add(dep);
    const output=Object.fromEntries([...keep].map(key=>[key,graph[key]]));
    output[id]={...spec,inputs:{...spec.inputs,project_id:projectId,segment_index:index},
        _meta:{...spec._meta,xiantu_dhv3_shot:{id:shot.id,start:shot.start,end:shot.end}}};
    return {...graphPrompt,output};
}
function widgetNodes(graph,output){
    const nodes=new Set();
    for(const id of Object.keys(output)){
        let canvas=graph;
        for(const key of id.split(":")){
            const target=canvas?.getNodeById?.(key)??canvas?.getNodeById?.(Number(key))??
                canvas?._nodes?.find(n=>String(n.id)===key);
            if(!target)break;
            nodes.add(target);
            canvas=target.subgraph;
        }
    }
    return [...nodes];
}
function studioWidgets(nodes,phase){
    for(const target of nodes)for(const widget of target.widgets||[]){
        if(typeof widget[phase]==="function")widget[phase]({isPartialExecution:true});
    }
}
const MODEL_PROFILES = Object.freeze([{id:"h3",label:"H3模型"}]);
const $ = (root, selector) => root.querySelector(selector);
const $$ = (root, selector) => [...root.querySelectorAll(selector)];
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const icon = (name) => `<span class="dh3-icon dh3-icon-${name}" aria-hidden="true"></span>`;
const time = (seconds) => {
    const value = Math.max(0, Number(seconds) || 0);
    const minutes = Math.floor(value / 60);
    const rest = value - minutes * 60;
    return `${String(minutes).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
};
const endpoint = (state, suffix="") => `/xiantu/dhv3/projects/${encodeURIComponent(state.id)}${suffix}`;

async function jsonFetch(url, options={}) {
    const response = await api.fetchApi(url, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || `请求失败 (${response.status})`);
    return data;
}

function button(label, cls="", data="") {
    return `<button type="button" class="dh3-btn ${cls}" ${data}>${label}</button>`;
}

function nativeFileInput(accept, multiple, marker) {
    // Stay outside the DOM: host styles must never turn a picker into a click layer.
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.hidden = true;
    input.tabIndex = -1;
    input.setAttribute(marker, "");
    return input;
}

function shell(profiles=MODEL_PROFILES) {
    const root = document.createElement("div");
    root.className = "dh3-overlay";
    // Keep workbench clicks away from host canvas/file-import handlers.
    // Pointer-up remains available to the waveform's window drag handlers.
    for (const type of ["pointerdown", "mousedown", "click", "dblclick"]) {
        root.addEventListener(type, event => event.stopPropagation());
    }
    root.innerHTML = `
      <main class="dh3-app" role="dialog" aria-modal="true" aria-label="MiniMax H3 数字人工作台">
        <header class="dh3-header">
          <div class="dh3-brand"><div class="dh3-logo"><img src="${new URL("./assets/xiantu-rabbit-logo.png", import.meta.url).href}" alt="闲兔"></div><div><h1><b>闲兔数字人工作台 V3</b></h1><p>分镜、音轨、参考图与视频成品统一管理</p></div></div>
          <nav class="dh3-model-profiles" aria-label="数字人模型">${profiles.map(profile=>`<button type="button" class="active" data-model-profile="${profile.id}"><span class="dh3-model-radio"><i></i></span><b>${profile.label}</b></button>`).join("")}</nav>
          <div class="dh3-head-actions"><div class="dh3-run-monitor"><div class="dh3-hardware-row"><div data-run-hardware><span data-hw-cpu>CPU --%</span><span data-hw-memory>内存 --%</span><span data-hw-vram>显存 --%</span><span data-hw-temp>温度 --℃</span></div><span>生成耗时 <time data-run-time>00:00</time></span></div><div class="dh3-run-phase-row"><b data-run-phase role="status">等待生成</b><span data-run-shot>分镜 0/1</span></div><progress data-run-progress max="100" value="0"></progress></div>${button("⚙ 设置", "mini", 'data-run-settings-toggle aria-expanded="false"')}${button("×", "close", "data-close")}<div class="dh3-run-settings" data-run-settings hidden><strong>生成设置</strong><label><input type="checkbox" data-cleanup-cache> 卸载缓存</label><label><input type="checkbox" data-cleanup-vram> 卸载显存</label><label><input type="checkbox" data-cleanup-models> 卸载模型</label><label>每 <input type="number" min="1" max="99" step="1" data-cleanup-every> 个分镜卸载一次</label><label><input type="checkbox" data-monitor-hardware> 监控硬件</label></div></div>
        </header>

        <aside class="dh3-panel dh3-resolution-settings">
          <div class="dh3-title">${icon("settings")}<b>基础设置</b></div>
          <label>${icon("screen")}<span>宽高比</span><select data-setting="aspect"><option>1:1（方形）</option><option>2:3（竖幅照片）</option><option>3:2（照片）</option><option>3:4（竖幅标准）</option><option>4:3（标准）</option><option>9:16（竖幅宽屏）</option><option selected>16:9（宽屏）</option><option>21:9（超宽屏）</option></select></label>
          <label>${icon("pixels")}<span>分辨率</span><select data-setting="megapixels"><option value="0.1">0.1</option><option value="0.2">0.2</option><option value="0.3">0.3</option><option value="0.4">0.4</option><option value="0.5">0.5</option><option value="0.6" selected>0.6</option><option value="0.7">0.7</option><option value="0.8">0.8</option><option value="0.9">0.9</option><option value="1.0">1.0</option><option value="1.1">1.1</option><option value="1.2">1.2</option><option value="1.3">1.3</option><option value="1.4">1.4</option><option value="1.5">1.5</option><option value="1.6">1.6</option><option value="1.7">1.7</option><option value="1.8">1.8</option><option value="1.9">1.9</option><option value="2.0">2.0</option></select></label>
          <label>${icon("multiple")}<span>帧率</span><select data-fps><option>24</option><option>25</option><option>30</option></select></label>
        </aside>

        <section class="dh3-panel dh3-scenes">

          <div class="dh3-scene-body"><div class="dh3-scene-main"><div class="dh3-title">${icon("scenes")}<b>分镜管理</b><em data-scene-count>1 个</em></div><div class="dh3-scene-list" data-scene-list></div></div>
            <div class="dh3-scene-actions">
              <div class="dh3-action-row">
                ${button(`${icon("copy")} 复制分镜`, "mini", "data-copy")}
                ${button(`${icon("trash")} 删除分镜`, "mini danger", "data-delete")}
                ${button(`${icon("clear")} 清空全部`, "mini", "data-clear")}
                ${button(`${icon("import")} 导入项目`, "mini", "data-import")}
                ${button(`${icon("export")} 导出项目`, "mini", "data-export")}
              </div>
              <div class="dh3-nav">${button("← 上一分镜", "mini", "data-prev")}${button("下一分镜 →", "mini", "data-next")}${button("＋ 增加分镜", "mini primary", "data-new-right")}</div>
              <div class="dh3-generate-row"><label class="dh3-filename-prefix"><span>保存文件名</span><input type="text" maxlength="80" placeholder="留空按分镜名；例：天华 或 /西游记/天华" title="命名规则与 V3 导演台一致；输出目录会自动分到数字人V3/放大前和数字人V3/放大后" data-filename-prefix></label>${button("▶ 开始生成", "generate", "data-generate")}</div>
            </div>
          </div>
        </section>

        <section class="dh3-panel dh3-settings">

          
          
          <label hidden data-generation-multiple-hidden>${icon("multiple")}<span>生成倍数</span><select data-setting="multiple"><option>32</option><option>16</option><option>64</option></select></label>
          
          <label>${icon("spark")}<span>技能选择</span><select data-setting="skill"><option value="auto">自动选择</option><option value="h3-prompt-writing">H3 通用提示词</option><option value="3d-animation-short-generator">3D 动画短片</option><option value="brand-promo-video-generator">品牌宣传视频</option><option value="co-op-game-intro-generator">合作游戏介绍</option><option value="handdrawn-live-video-generator">手绘实拍视频</option><option value="minimalist-product-ad-generator">极简产品广告</option><option value="music-video-subtitle-generator">音乐视频字幕</option><option value="paper-collage-explainer-generator">纸张拼贴解说</option><option value="papercraft-stop-motion-explainer">纸艺定格解说</option></select></label>
          <label>${icon("avatar")}<span>表演模式</span><select data-setting="performance_mode"><option value="singing">人物演唱</option><option value="speaking">数字人口播</option></select></label>
          <div class="dh3-director-tools">${button("标记功能", "mini", "data-open-function-marks")}</div>
        </section>

        <section class="dh3-panel dh3-audio">
          <div class="dh3-audio-tools">
            <div class="dh3-title">${icon("audio")}<b>音频编辑</b></div>
            ${button(`${icon("upload")} 上传音频`, "primary", "data-audio-upload")}
            ${button(`${icon("replace")} 替换音频`, "mini", "data-audio-replace")}
            ${button(`${icon("cut")} 在游标处切分`, "mini", "data-crop")}
            ${button(`${icon("remove")} 删除切点`, "mini danger-soft", "data-remove")}
            ${button(`${icon("clean")} 清除选择`, "mini", "data-deselect")}
            ${button("− 缩小", "mini", "data-zoom-out-2")}${button("＋ 放大", "mini", "data-zoom-in-2")}
            <label class="dh3-zoom">缩放<input type="range" min="1" max="8" step="0.25" value="1" data-zoom><b data-zoom-text>1×</b></label>
            <span class="dh3-tool-spacer"></span>
            ${button(`${icon("marker")} 显示标记`, "mini", "data-marker")}
          </div>
          <div class="dh3-track-strip" data-track-strip></div>
          <div class="dh3-wave-wrap" data-wave-wrap><div class="dh3-wave-stage" data-wave-stage>
            <div class="dh3-track-tag" data-track-tag>A1 音频</div>
            <canvas class="dh3-wave" data-wave tabindex="0"></canvas>
            <div class="dh3-wave-empty" data-wave-empty>上传音频后在这里显示完整音轨</div>
            <div class="dh3-wave-line dh3-hover-line" data-hover-line><span></span></div>
            <div class="dh3-wave-line dh3-playhead-line" data-playhead-line></div>
            <div data-cut-handles></div>
          </div></div>
          <div class="dh3-player-row">
            <div class="dh3-range-card"><i></i><span>当前分镜音频区间</span><strong data-range>0.00 s – 0.00 s</strong><small data-range-duration>时长 0.00 秒</small></div>
            <button class="dh3-play" data-play>▶</button><span data-player-time>00:00 / 00:00</span>
            <input class="dh3-seek" type="range" min="0" max="1" step="0.001" value="0" data-seek>
            <span class="dh3-speaker">◖))</span><input class="dh3-volume" type="range" min="0" max="1" step="0.01" value="1" data-volume><b>100</b>
          </div>
          <audio data-audio></audio>
        </section>

        <div class="dh3-lower">
          <section class="dh3-panel dh3-refs">
            <div class="dh3-ref-tools">${button("当前参考图", "mini primary", "data-ref-current")}${button("资产库", "mini", "data-ref-library")}</div>
            <div class="dh3-drop" data-ref-drop>${icon("picture")}<b>点击上传当前分镜参考图</b><span>支持 JPG / PNG / WEBP</span><small>建议 1280 × 720 以上，最多 9 张</small><div class="dh3-thumbs" data-thumbs></div></div>
            <label class="dh3-ref-size">参考图尺寸<select data-ref-size><option value="max">最大</option><option value="match">匹配</option></select></label>
          </section>
          <section class="dh3-panel dh3-prompt dh3-prompt-visible original">
            <div class="dh3-prompt-head"><div class="dh3-title">${icon("pen")}<b data-prompt-title>提示词</b><nav class="dh3-prompt-tabs"><button type="button" class="active" data-prompt-tab="original">提示词</button><button type="button" data-prompt-tab="optimized">优化后</button></nav></div><div class="dh3-prompt-actions"><label class="dh3-auto-optimize"><input type="checkbox" data-auto-optimize> 自动优化</label>${button("⚙ 优化设置","mini","data-opt-open")}<button type="button" data-clear-prompt>清空</button></div></div>
            <div class="dh3-prompt-editor" contenteditable="true" data-original data-placeholder="输入当前数字人的动作、表情、说话状态、镜头和环境要求；输入 @ 可插入参考图..."></div>
            <div class="dh3-mention-menu" data-mention-menu hidden></div><small>字数: <b data-original-count>0</b></small>
          </section>
          <section class="dh3-panel dh3-video-preview"><div class="dh3-title">${icon("picture")}<b>生成后的视频</b><em data-preview-title>未选择</em></div><div class="dh3-video-stage"><video controls playsinline data-result-video></video><div data-result-empty>生成完成后在这里预览视频</div></div></section>
          <section class="dh3-panel dh3-video-list-panel"><div class="dh3-result-head"><div class="dh3-title">${icon("more")}<b>生成列表</b><em data-result-count>0 个</em></div><div class="dh3-result-actions"><label><input type="checkbox" data-result-all> 全选</label>${button("删除选中", "mini danger", "data-result-delete")}${button("输出目录", "mini", "data-result-folder")}${button("合并输出", "mini primary", "data-result-merge")}</div></div><nav class="dh3-result-tabs"><button type="button" data-result-tab="before">放大前</button><button type="button" class="active" data-result-tab="after">放大后</button><button type="button" data-result-tab="merged">合并成片</button></nav><div class="dh3-video-list" data-result-list></div></section>
        </div>
        <footer class="dh3-footer"><span data-summary>ⓘ 当前分镜：01 - 分镜 01　 音频时长：0.00 秒　 画幅：16:9　 尺寸：576 × 1024</span><strong>● 准备就绪 · 请编辑分镜素材，然后连接后端工作流生成视频</strong></footer>
        <div class="dh3-asset-backdrop" data-asset-dialog hidden><section class="dh3-asset-dialog" role="dialog" aria-modal="true"><header><div class="dh3-title">${icon("picture")}<b>资产库</b><em data-asset-folder-name>尚未添加图片</em></div>${button("×","close","data-asset-close")}</header><div class="dh3-asset-actions">${button("批量上传图片","primary","data-asset-files-pick")}${button("全部选择","mini","data-asset-select-all")}${button("全部取消","mini","data-asset-select-none")}${button("删除选择","mini danger","data-asset-delete")}<span>可直接拖入图片；勾选后应用到当前分镜</span></div><nav class="dh3-asset-tabs"><button type="button" class="active" data-asset-category="all">全部资产</button><button type="button" data-asset-category="character">角色资产</button><button type="button" data-asset-category="scene">场景资产</button><button type="button" data-asset-category="prop">道具资产</button><button type="button" data-asset-category="other">其他资产</button></nav><div class="dh3-asset-grid" data-asset-grid></div><div class="dh3-asset-empty" data-asset-empty>点击“批量上传图片”或直接拖入图片添加素材</div><footer>${button("取消","mini","data-asset-close")}${button("应用选中","primary","data-asset-apply")}</footer></section></div>
        <div class="dh3-opt-backdrop" data-opt-dialog hidden><section class="dh3-opt-dialog" role="dialog" aria-modal="true"><header><div class="dh3-title">${icon("spark")}<b>Qwen H3 优化设置</b></div><div>${button("刷新模型","mini","data-opt-model-refresh")}${button("×","close","data-opt-close")}</div></header><div class="dh3-opt-grid">
          <label><span>语言模型</span><select data-opt-setting="llm_model" data-opt-model="language"><option value="">正在读取模型…</option></select></label>
          <label><span>视觉模型</span><select data-opt-setting="vision_model" data-opt-model="vision"><option value="">正在读取模型…</option></select></label>
          <label><span>推理强度</span><select data-opt-setting="reasoning_effort"><option value="low">低</option><option value="medium">中</option><option value="high">高</option></select></label>
          <label><span>最大 Token</span><input type="number" min="256" max="32768" step="256" data-opt-setting="max_tokens" value="8192"></label>
          <label><span>视频采样帧/秒</span><input type="number" min="1" max="16" step="1" data-opt-setting="video_sample_frames_per_sec" value="2"></label>
          <label><span>随机种子</span><input type="number" min="0" step="1" data-opt-setting="seed" value="0"></label>
          <label class="check"><input type="checkbox" data-opt-setting="think_mode"><span>思考模式</span></label>
          <label class="check"><input type="checkbox" data-opt-setting="force_unload_model" checked><span>生成后卸载模型</span></label>
        </div><footer>${button("完成","primary","data-opt-close")}</footer></section></div>
      </main>`;
    return root;
}

function studio(node) {
    const mediaBackend=String(node.widgets?.find(w=>w.name==="model_profile")?.value||"");
    const mediaLabels={longcat16:"LongCat-Avatar 1.6",echomimic_flash:"EchoMimicV3 Flash"};
    const root = shell(mediaLabels[mediaBackend]?[{id:mediaBackend,label:mediaLabels[mediaBackend]}]:MODEL_PROFILES);
    const audio = $(root, "[data-audio]");
    const canvas = $(root, "[data-wave]");
    const context = canvas.getContext("2d");
    const waveWrap = $(root, "[data-wave-wrap]");
    const waveStage = $(root, "[data-wave-stage]");
    const playheadLine = $(root, "[data-playhead-line]");
    const hoverLine = $(root, "[data-hover-line]");
    const promptEditor = $(root, "[data-original]");
    let state = null, decoded = null, zoom = 1, showMarkers = true, saving = 0, playFrame = 0, zoomFrame = 0, audioSeekToken = 0, audioSeeking = false;
    let audioContext = null, localAudioUrl = "", audioLoadToken = 0;
    let pinnedTime = 0, selectedCutIndex = -1, promptRange = null, promptView = "original", resultView = "after", previewResultId = "", generationActive = false, generationStopRequested = false, generationPercent = 0, generationResetTimer = 0, generationPulseTimer = 0, generationOwnerToken = "", generationHistoryTimer = 0;
    let projectSaveQueue = Promise.resolve();
    let cleanupController = null;
    let libraryAssets = null, assetCategories = [], libraryLoading = false;
    let assetMode = false, assetFiles = [], assetCategory = "all", assetTargetSegmentIndex = 0, pendingRefSegmentIndex = 0;
    let referenceScopeSaving = false;
    const refFields = {current:"refs"};
    const refLabels = {current:"当前分镜参考图"};
    const projectWidget = node.widgets?.find(w => w.name === "project_id");
    const segmentWidget = node.widgets?.find(w => w.name === "segment_index");
    const generateButton = $(root,"[data-generate]");
    let hardwareClock=0,runClock=0,hardwareBusy=false,closed=false,runStartedAt=0,runElapsedMs=0,activeExecutionNode=null;
    let generationEarlyEvents=[];
    const generationLog=[];
    const runSettings=()=>({...{cache:false,vram:false,models:false,every:1,monitorHardware:true},...(state?.settings?.run_settings||{})});
    const tickRunClock=()=>{const seconds=Math.floor((runStartedAt?Date.now()-runStartedAt:runElapsedMs)/1000);$(root,"[data-run-time]").textContent=`${String(Math.floor(seconds/60)).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")}`;};
    const appendRunLog=message=>{if(!message||generationLog.at(-1)?.message===message)return;generationLog.push({message,text:`${new Date().toLocaleTimeString()} ${message}`});if(generationLog.length>60)generationLog.shift();const text=generationLog.map(item=>item.text).join("\n");$(root,"[data-run-phase]").title=text;};
    const refreshHardware=async()=>{if(closed||root.hidden||!runSettings().monitorHardware||hardwareBusy)return;hardwareBusy=true;try{const values=await jsonFetch('/xiantu/dhv3/hardware');if(closed)return;for(const [key,label,unit] of [['cpu','CPU','%'],['memory','内存','%'],['vram','显存','%'],['temp','温度','℃']])$(root,`[data-hw-${key}]`).textContent=`${label} ${values[key==='temp'?'temperature':key]??'--'}${unit}`;}catch(error){if(!closed)$(root,"[data-run-hardware]").title=error.message;}finally{hardwareBusy=false;}};
    const syncRunSettings=()=>{const config=runSettings();for(const key of ['cache','vram','models'])$(root,`[data-cleanup-${key}]`).checked=Boolean(config[key]);if(document.activeElement!==$(root,"[data-cleanup-every]"))$(root,"[data-cleanup-every]").value=config.every;$(root,"[data-monitor-hardware]").checked=config.monitorHardware;$(root,"[data-run-hardware]").hidden=!config.monitorHardware;clearInterval(hardwareClock);hardwareClock=0;if(config.monitorHardware){void refreshHardware();hardwareClock=setInterval(refreshHardware,2000);}};
    const saveRunSetting=async(key,value)=>{state.settings.run_settings={...runSettings(),[key]:value};await save();syncRunSettings();};
    const setGenerationState = (phase, percent=generationPercent, message="") => {
        clearTimeout(generationResetTimer);
        if(phase==="success"||phase==="error"||phase==="idle"){clearInterval(generationPulseTimer);generationPulseTimer=0;clearInterval(generationHistoryTimer);generationHistoryTimer=0;}
        generationPercent=Math.max(0,Math.min(100,Number(percent)||0));
        const label=$(root,"[data-run-phase]");
        label.textContent=message||`${phase==="running"?"正在生成":phase==="submitting"?"正在提交":phase==="success"?"生成完成":phase==="error"?"生成失败":"准备生成"} · ${Math.round(generationPercent)}%`;
        $(root,"[data-run-phase]").textContent=label.textContent;
        $(root,"[data-run-progress]").value=generationPercent;
        $(root,"[data-run-shot]").textContent=`分镜 ${generationCompleted||0}/${generationTotal||state?.segments?.length||1}`;
        appendRunLog(label.textContent);
        const busy=["submitting","running","stopping"].includes(phase);
        if(busy&&!runStartedAt){runStartedAt=Date.now();runElapsedMs=0;runClock=setInterval(tickRunClock,250);}
        if(!busy&&runStartedAt){runElapsedMs=Date.now()-runStartedAt;runStartedAt=0;clearInterval(runClock);runClock=0;}
        tickRunClock();
        if(phase==="stopping"){generationActive=true;generateButton.disabled=true;generateButton.textContent="正在停止…";}
        else if(phase==="submitting"){generationActive=true;generateButton.disabled=false;generateButton.textContent="■ 停止生成";}
        else if(phase==="running"){generationActive=true;generateButton.disabled=generationStopRequested;generateButton.textContent=generationStopRequested?"正在停止…":"■ 停止生成";}
        else if(phase==="success"){generationActive=false;if(node._dh3GenerationOwner===generationOwnerToken)node._dh3GenerationOwner="";generateButton.disabled=false;generateButton.textContent="✓ 生成完成（可再次生成）";}
        else if(phase==="error"){generationActive=false;if(node._dh3GenerationOwner===generationOwnerToken)node._dh3GenerationOwner="";generateButton.disabled=false;generateButton.textContent="⚠ 生成失败（点击重试）";}
        else{generationActive=false;generateButton.disabled=false;generateButton.textContent="▶ 开始生成";}
    };

    const selected = () => state?.segments?.[Math.max(0, Math.min(state.selected_segment || 0, state.segments.length - 1))];
    const audioTracks = () => state?.audio_tracks || [];
    const selectedAudioTrack = () => audioTracks()[Math.max(0, Math.min(Number(state?.selected_audio_track || 0), audioTracks().length - 1))];
    let qwenModelsLoaded = false;
    const fillModelSelect = (select, names, current, fallback) => {
        const available = Array.isArray(names) ? names : [];
        const choices = [...available];
        const saved = String(current || "");
        if (saved && !choices.includes(saved)) choices.unshift(saved);
        if (!choices.length && fallback) choices.push(String(fallback));
        select.innerHTML = choices.length
            ? choices.map(name => `<option value="${esc(name)}">${esc(name)}${name===saved&&!available.includes(name)?"（当前值，文件未找到）":""}</option>`).join("")
            : '<option value="">未检测到 GGUF 模型</option>';
        select.value = choices.includes(saved) ? saved : (choices[0] || "");
    };
    const loadQwenModels = async (force=false) => {
        if (qwenModelsLoaded && !force) return;
        const language = $(root, '[data-opt-model="language"]');
        const vision = $(root, '[data-opt-model="vision"]');
        language.disabled = vision.disabled = true;
        try {
            const data = await jsonFetch('/xiantu/dhv3/qwen-models');
            fillModelSelect(language, data.models, state.settings.llm_model, data.default_model);
            fillModelSelect(vision, data.projectors, state.settings.vision_model, data.default_projector);
            qwenModelsLoaded = true;
            if (!data.installed) notify('未检测到 数字人 V3 本地运行库', true);
            else if (!data.models?.length || !data.projectors?.length) notify(`模型目录缺少 GGUF：${data.directory}`, true);
        } catch (error) {
            fillModelSelect(language, [], state.settings.llm_model, 'Qwen3.8-27B-Q4_K_M.gguf');
            fillModelSelect(vision, [], state.settings.vision_model, 'mmproj-F16.gguf');
            notify(`读取 Qwen H3 模型失败：${error.message}`, true);
        } finally {
            language.disabled = vision.disabled = false;
        }
    };
    const normalizeAudioTracks = () => {
        if(!state)return;
        if(!Array.isArray(state.audio_tracks))state.audio_tracks=[];
        if(!state.audio_tracks.length&&state.audio?.path)state.audio_tracks=[{...state.audio,id:state.audio.id||newStudioId().replaceAll("-","").slice(0,12),duration:Number(state.duration||0),sample_rate:Number(state.sample_rate||0),offset:0,volume:1,muted:false}];
        state.audio_tracks.forEach((track,index)=>{track.id ||= newStudioId().replaceAll("-","").slice(0,12);track.label=`A${index+1}`;track.offset=Number(track.offset||0);track.volume=Number.isFinite(Number(track.volume))?Number(track.volume):1;track.muted=!!track.muted;});
        state.selected_audio_track=Math.max(0,Math.min(Number(state.selected_audio_track||0),Math.max(0,state.audio_tracks.length-1)));
        state.audio=selectedAudioTrack()||null;
    };
    const normalizeSegments = () => {
        const used=new Set();
        state?.segments?.forEach((segment,index)=>{
            if(!segment.id||used.has(String(segment.id)))segment.id=newStudioId().replaceAll("-","").slice(0,12);
            used.add(String(segment.id));
            segment.name='分镜 '+String(index+1).padStart(2,"0");
        });
        const last=state?.segments?.[state.segments.length-1],duration=Number(state?.duration||0);
        if(last&&duration>Number(last.start))last.end=duration;
    };
    const media = path => endpoint(state, `/media/${String(path).split("/").map(encodeURIComponent).join("/")}`);
    const decodeAudio = async buffer => {
        audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
        return audioContext.decodeAudioData(buffer.slice(0));
    };
    const loadSelectedAudioTrack = async ({keepDecoded=false, localFile=null}={}) => {
        const loadToken=++audioLoadToken;
        normalizeAudioTracks();
        if(!keepDecoded)decoded=null;
        audio.pause();
        if(localAudioUrl){URL.revokeObjectURL(localAudioUrl);localAudioUrl="";}
        audio.removeAttribute("src");audio.load();
        if(!audioTracks().length){drawWave();return;}
        const activeTracks=audioTracks().filter(track=>!track.muted);
        const directTrack=activeTracks.length===1
            && Math.abs(Number(activeTracks[0].offset||0))<.001
            && Math.abs(Number(activeTracks[0].volume??1)-1)<.001
            ? activeTracks[0] : null;
        const source=directTrack
            ? `${media(directTrack.path)}?t=${Date.now()}`
            : `${endpoint(state,"/audio/mix")}?t=${Date.now()}`;
        if(localFile){localAudioUrl=URL.createObjectURL(localFile);audio.src=localAudioUrl;}else audio.src=source;
        audio.load();
        if(!keepDecoded){
            try{
                const response=await fetch(source,{cache:"no-store"});
                if(!response.ok)throw new Error(`HTTP ${response.status}`);
                const loaded=await decodeAudio(await response.arrayBuffer());
                if(loadToken!==audioLoadToken)return;
                decoded=loaded;
            }catch(error){if(loadToken!==audioLoadToken)return;notify(`音轨读取失败：${error.message}`,true);}
        }
        drawWave();
    };
    const refsFor = () => referenceImages(state);
    const promptAssets = () => Object.keys(refFields).flatMap(kind => refsFor(kind));
    const makePromptImage = (token, record) => {
        const chip=document.createElement("span");chip.className="dh3-inline-image";chip.contentEditable="false";chip.dataset.token=token;chip.title=`${token} · ${record?.name||"参考图"}`;
        if(record){const image=document.createElement("img");image.src=media(record.path);image.alt="";image.draggable=false;chip.appendChild(image);}
        const label=document.createElement("b");label.textContent=token;chip.appendChild(label);return chip;
    };
    const renderPrompt = () => {
        const segment=selected(), field=promptView==="optimized"?"optimized_prompt":"original_prompt", prompt=String(segment?.[field]||""), assets=promptAssets(), fragment=document.createDocumentFragment();let cursor=0;
        promptEditor.dataset.promptMode=promptView;
        $(root,"[data-prompt-title]").textContent="提示词";
        $$(root,"[data-prompt-tab]").forEach(tab=>tab.classList.toggle("active",tab.dataset.promptTab===promptView));
        promptEditor.dataset.placeholder=promptView==="optimized"?"生成后在这里显示优化后的提示词，也可以手动编辑...":"输入当前数字人的动作、表情、说话状态、镜头和环境要求；输入 @ 可插入参考图...";
        for(const match of prompt.matchAll(/<(?:image\s*|picture\s*)(\d+)>/gi)){const offset=Number(match.index||0),token=`<image${Number(match[1])}>`;if(offset>cursor)fragment.appendChild(document.createTextNode(prompt.slice(cursor,offset)));fragment.appendChild(makePromptImage(token,assets[Number(match[1])-1]));cursor=offset+match[0].length;}
        if(cursor<prompt.length)fragment.appendChild(document.createTextNode(prompt.slice(cursor)));promptEditor.replaceChildren(fragment);promptRange=null;
    };
    const promptText = () => [...promptEditor.childNodes].map(node => node.nodeType===Node.TEXT_NODE ? node.textContent : (node.dataset?.token || node.textContent || "")).join("").replace(/\u00a0/g," ");
    const rememberPromptRange = () => {const selection=window.getSelection();if(selection?.rangeCount&&promptEditor.contains(selection.anchorNode))promptRange=selection.getRangeAt(0).cloneRange();};
    const insertPromptImage = (index) => {
        const assets=promptAssets(), record=assets[index];if(!record)return;const token=`<image${index+1}>`;promptEditor.focus();const selection=window.getSelection();let range=promptRange&&promptEditor.contains(promptRange.commonAncestorContainer)?promptRange.cloneRange():document.createRange();if(!promptRange||!promptEditor.contains(range.commonAncestorContainer)){range.selectNodeContents(promptEditor);range.collapse(false);}if(range.collapsed&&range.startContainer?.nodeType===Node.TEXT_NODE&&range.startOffset>0&&range.startContainer.textContent[range.startOffset-1]==="@")range.setStart(range.startContainer,range.startOffset-1);range.deleteContents();const before=document.createTextNode(promptEditor.textContent?" ":"");const chip=makePromptImage(token,record);const after=document.createTextNode(" ");const fragment=document.createDocumentFragment();fragment.append(before,chip,after);range.insertNode(fragment);range.setStartAfter(after);range.collapse(true);selection.removeAllRanges();selection.addRange(range);promptRange=range.cloneRange();const field=promptEditor.dataset.promptMode==="optimized"?"optimized_prompt":"original_prompt";selected()[field]=promptText();$(root,"[data-original-count]").textContent=selected()[field].length;$(root,"[data-mention-menu]").hidden=true;save();notify(`已插入 ${token} · ${record.name}`);
    };
    const showMentionMenu = () => {const menu=$(root,"[data-mention-menu]"),assets=promptAssets();if(!assets.length){menu.hidden=true;return;}menu.innerHTML=assets.map((record,index)=>`<button type="button" data-mention="${index}"><img src="${media(record.path)}"><span><b>&lt;image${index+1}&gt;</b>${esc(record.name)}</span></button>`).join("");menu.hidden=false;$$ (menu,"[data-mention]").forEach(button=>button.onclick=()=>insertPromptImage(Number(button.dataset.mention)));};
    const notify = (message, bad=false) => {
        const footer = $(root, ".dh3-footer strong");
        footer.textContent = `${bad ? "●" : "●"} ${message}`;
        footer.classList.toggle("bad", bad);
    };
    const syncWidgets = () => {
        if (projectWidget) projectWidget.value = state?.id || "";
        if (segmentWidget) segmentWidget.value = state?.selected_segment || 0;
        node.setDirtyCanvas?.(true, true);
    };
    const save = async ({writeOptimizedPrompt=false,throwOnError=false}={}) => {
        if (!state) return;
        const ticket = ++saving;
        try {
            const payload = writeOptimizedPrompt
                ? {...state, _write_optimized_prompt_ids:[String(selected()?.id || "")]}
                : state;
            // Keep filename edits and generated-result writes in request order.
            const url=endpoint(state),body=JSON.stringify(payload);
            const pending=projectSaveQueue.catch(()=>{}).then(()=>jsonFetch(url,{method:"PUT",headers:{"Content-Type":"application/json"},body}));
            projectSaveQueue=pending;
            const data = await pending;
            if (ticket === saving) state = data.project;
            syncWidgets();
        } catch (error) { notify(error.message, true);if(throwOnError)throw error; }
    };
    const aspectRatio = aspect => ({"1:1":1,"2:3":2/3,"3:2":3/2,"3:4":3/4,"4:3":4/3,"9:16":9/16,"16:9":16/9,"21:9":21/9})[String(aspect||"").split(/[（ (]/)[0]] || 16/9;
    const resolutionFor = (megapixels, aspect=state.settings.aspect, multiple=Number(state.settings.multiple)||32) => {
        const pixels=Math.max(.1,Number(megapixels)||.6)*1024*1024,ratio=aspectRatio(aspect);
        const width=Math.max(multiple,Math.round(Math.sqrt(pixels*ratio)/multiple)*multiple);
        const height=Math.max(multiple,Math.round(Math.sqrt(pixels/ratio)/multiple)*multiple);
        return `${width} × ${height}`;
    };
    const resolutionChoices = () => [...new Set(Array.from({length:20},(_,index)=>resolutionFor(((index+1)/10).toFixed(1))))];
    const calculate = (fromResolution=false) => {
        const settings = state.settings;
        const multiple = Number(settings.multiple);
        if(!fromResolution)settings.resolution=resolutionFor(settings.megapixels,settings.aspect,multiple);
        const match = String(settings.resolution || "").match(/(\d+)\s*[x×*]\s*(\d+)/i);
        if (!match) return false;
        settings.width = Math.max(multiple, Math.round(Number(match[1]) / multiple) * multiple);
        settings.height = Math.max(multiple, Math.round(Number(match[2]) / multiple) * multiple);
        settings.resolution = `${settings.width} × ${settings.height}`;
        return true;
    };
    function renderScenes() {
        const list = $(root, "[data-scene-list]");
        list.innerHTML = state.segments.map((segment, index) => `<div class="dh3-scene ${index === state.selected_segment ? "active" : ""}" data-scene="${index}"><input type="checkbox" data-scene-generate="${index}" title="勾选后生成此分镜" ${segment.generate_selected!==false?"checked":""}><button type="button" data-scene-select="${index}"><b>${String(index+1).padStart(2,"0")} - ${esc(segment.name)}</b><small>${time(segment.start)} – ${time(segment.end)}</small></button></div>`).join("");
        $(root, "[data-scene-count]").textContent = `${state.segments.length} 个`;
        $$ (list, "[data-scene-select]").forEach(el => el.onclick = () => selectSegment(Number(el.dataset.sceneSelect)));
        $$ (list, "[data-scene-generate]").forEach(el => el.onchange = async () => { state.segments[Number(el.dataset.sceneGenerate)].generate_selected=el.checked;await save(); });
    }
    function renderAudioTracks() {
        normalizeAudioTracks();
        const host=$(root,"[data-track-strip]");
        const total=Math.max(.01,Number(state.duration||0));
        host.innerHTML=audioTracks().map((track,index)=>`<div class="dh3-track-chip ${index===state.selected_audio_track?"active":""} ${track.muted?"muted":""}" style="flex:${Math.max(.05,Number(track.duration||0))/total} 1 0"><button type="button" data-track-select="${index}"><b>${index+1}</b><span>${esc(track.name||`音频片段 ${index+1}`)}</span><small>${Number(track.duration||0).toFixed(2)}s</small></button><button type="button" title="${track.muted?"取消静音":"静音片段"}" data-track-mute="${index}">${track.muted?"🔇":"🔊"}</button><button type="button" title="删除片段" data-track-delete="${index}">×</button></div>`).join("");
        $(root,"[data-track-tag]").textContent="音频";
        $$ (host,"[data-track-select]").forEach(button=>button.onclick=async()=>{state.selected_audio_track=Number(button.dataset.trackSelect);normalizeAudioTracks();pinnedTime=Number(selectedAudioTrack()?.offset||0);await save();renderAudioTracks();positionWaveLine(playheadLine,pinnedTime);});
        $$ (host,"[data-track-mute]").forEach(button=>button.onclick=async()=>{const track=audioTracks()[Number(button.dataset.trackMute)];track.muted=!track.muted;await save();await loadSelectedAudioTrack();renderAudioTracks();notify(track.muted?`片段 ${Number(button.dataset.trackMute)+1} 已静音`:`片段 ${Number(button.dataset.trackMute)+1} 已取消静音`);});
        $$ (host,"[data-track-delete]").forEach(button=>button.onclick=async()=>{
            const track=audioTracks()[Number(button.dataset.trackDelete)];
            try{
                const data=await jsonFetch(endpoint(state,"/audio/remove"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({track_id:track.id})});
                state=data.project;normalizeAudioTracks();
                ++audioSeekToken;audioSeeking=false;pinnedTime=0;selectedCutIndex=-1;
                await loadSelectedAudioTrack();
                playheadLine.style.left="0%";hoverLine.style.display="none";
                $(root,"[data-player-time]").textContent=`${time(0)} / ${time(state.duration||0)}`;
                $(root,"[data-seek]").value=0;
                render();notify("音轨已删除");
            }catch(error){notify(error.message,true);}
        });
    }
    function renderThumbs() {
        const segment = selected();
        segment.refs ||= [];
        const records = refsFor();
        const box = $(root, "[data-thumbs]");
        const all=promptAssets();
        box.innerHTML = records.map((ref,index)=>{const tokenIndex=all.indexOf(ref)+1,globalScope=isReferenceGlobal(state,ref);const removeLabel=globalScope?`从全部分镜移除参考图 ${index+1}`:`删除当前分镜参考图 ${index+1}`;return `<figure data-insert-ref="${index}" title="点击插入 <image${tokenIndex}>"><div class="dh3-ref-image"><img src="${media(ref.path)}"><label class="dh3-ref-global" title="勾选后所有分镜共用这张图；取消后仅保留已有的分镜引用"><input type="checkbox" data-ref-global="${index}" ${globalScope?"checked":""} ${referenceScopeSaving?"disabled":""}>全局</label><button type="button" class="dh3-ref-remove" data-remove-ref="${index}" title="${removeLabel}" aria-label="${removeLabel}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7"/></svg></button></div><figcaption><b>&lt;image${tokenIndex}&gt;</b> ${esc(ref.name)}</figcaption></figure>`;}).join("");
        const drop=$(root,"[data-ref-drop]");drop.classList.toggle("has-images",!!records.length);drop.querySelector(":scope > b").textContent=`点击上传${refLabels.current}`;
        $$ (box,"[data-insert-ref]").forEach(card=>card.onclick=event=>{if(event.target.closest("button,label,input"))return;const record=records[Number(card.dataset.insertRef)];insertPromptImage(all.indexOf(record));});
        $$ (box,"[data-ref-global]").forEach(input=>{input.onpointerdown=event=>event.stopPropagation();input.onclick=event=>event.stopPropagation();input.onchange=event=>{event.stopPropagation();changeReferenceScope(Number(input.dataset.refGlobal),input.checked);};});
        $$ (box, "[data-remove-ref]").forEach(btn => {
            btn.onpointerdown=event=>event.stopPropagation();
            btn.onclick=async event=>{event.preventDefault();event.stopPropagation();removeReferenceImage(state,Number(btn.dataset.removeRef));renderThumbs();renderPrompt();await save();};
        });
    }
    async function changeReferenceScope(index,enabled) {
        if (!state || referenceScopeSaving) return;
        const previousRefs=structuredClone(state.global_refs||[]), previousLocal=new Map(state.segments.map(segment=>[segment.id,structuredClone(segment.refs||[])]));let applied=false;
        try { setReferenceGlobal(state,index,enabled);applied=true;referenceScopeSaving=true;renderThumbs();renderPrompt();await save({throwOnError:true}); }
        catch(error) { state.global_refs=previousRefs;state.segments.forEach(segment=>{if(previousLocal.has(segment.id))segment.refs=previousLocal.get(segment.id);});if(!applied)notify(error.message,true); }
        finally { referenceScopeSaving=false;renderThumbs();renderPrompt(); }
    }
    function renderAssetLibrary() {
        const grid=$(root,"[data-asset-grid]"), empty=$(root,"[data-asset-empty]"),tabs=$(root,".dh3-asset-tabs");
        const categories=assetCategories.length?assetCategories:[{id:"character",name:"角色资产"},{id:"scene",name:"场景资产"},{id:"prop",name:"道具资产"},{id:"other",name:"其他资产"}];
        tabs.innerHTML=[{id:"all",name:"全部资产"},...categories].map(item=>`<button type="button" class="${assetCategory===item.id?"active":""}" data-asset-category="${esc(item.id)}">${esc(item.name)}</button>`).join("");
        $$(tabs,"[data-asset-category]").forEach(tab=>tab.onclick=()=>{assetCategory=tab.dataset.assetCategory;renderAssetLibrary();});
        const visible=assetFiles.map((item,index)=>({item,index})).filter(({item})=>assetCategory==="all"||(item.category||"other")===assetCategory);
        grid.innerHTML=visible.map(({item,index})=>`<label class="dh3-asset-item ${item.selected?"selected":""}" data-asset-index="${index}"><img src="${item.url||media(item.path)}" alt=""><span>${esc(item.name)}</span><input type="checkbox" ${item.selected?"checked":""}><select data-asset-move="${index}" title="选择资产分类">${categories.map(category=>`<option value="${esc(category.id)}" ${item.category===category.id?"selected":""}>${esc(category.name)}</option>`).join("")}</select></label>`).join("");
        empty.hidden=!!visible.length;
        $(root,"[data-asset-folder-name]").textContent=libraryLoading?"正在读取公共资产库…":libraryAssets===null?"尚未读取公共资产库":`公共资产 · ${assetFiles.length} 张`;
        $$(grid,"[data-asset-index]").forEach(card=>card.onchange=event=>{if(event.target.tagName==="SELECT")return;const item=assetFiles[Number(card.dataset.assetIndex)];item.selected=card.querySelector("input").checked;card.classList.toggle("selected",item.selected);});
        $$(grid,"[data-asset-move]").forEach(select=>select.onchange=async event=>{event.stopPropagation();const item=assetFiles[Number(select.dataset.assetMove)];try{await libraryPost("update",{asset_id:item.id,category:select.value});await loadAssetLibrary(new Set(assetFiles.filter(item=>item.selected).map(item=>String(item.id))));}catch(error){notify(error.message,true);renderAssetLibrary();}});
    }
    const syncAssetFilesFromState = (selectedIds=new Set()) => {
        assetFiles=(libraryAssets||[]).map(item=>({...item,selected:selectedIds.has(String(item.id))}));
    };
    const libraryPost=(action,payload)=>jsonFetch(endpoint(state,`/library/${action}`),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const loadAssetLibrary=async(selectedIds=new Set())=>{
        libraryLoading=true;renderAssetLibrary();
        try{const data=await jsonFetch(endpoint(state,"/library"));libraryAssets=data.library.assets||[];assetCategories=data.library.categories||[];syncAssetFilesFromState(selectedIds);}
        finally{libraryLoading=false;renderAssetLibrary();}
    };
    const imageFiles = files => [...(files||[])].filter(file=>String(file.type||"").startsWith("image/")||/\.(jpe?g|png|webp)$/i.test(file.name||""));
    const useAssetFiles = async files => {
        const images=imageFiles(files);if(!images.length)return notify("请拖入 JPG、PNG 或 WEBP 图片",true);
        notify(`正在上传 ${images.length} 张资产图片…`);
        const form=new FormData();form.append("category",assetCategory==="all"?"other":assetCategory);images.forEach((file,index)=>form.append(`file_${index}`,file,file.name));
        try{const data=await jsonFetch(endpoint(state,"/assets"),{method:"POST",body:form});state=data.project;await loadAssetLibrary(new Set((data.added||[]).map(item=>String(item.shared_asset_id||item.id))));assetMode=true;notify(`已保存 ${data.added?.length||0} 张图片到公共资产库`);}catch(error){notify(error.message,true);}
    };
    const resultUrl = record => `/view?filename=${encodeURIComponent(record.filename)}&type=${encodeURIComponent(record.type||"output")}&subfolder=${encodeURIComponent(record.subfolder||"")}&t=${encodeURIComponent(record.created||Date.now())}`;
    const resultKind = record => {const path=`${record?.subfolder||""}/${record?.filename||""}`.replaceAll("\\","/");if(path.includes("/合并成品/")||String(record?.segment_id)==="merged")return "merged";if(path.includes("/放大前/")||/^H3_Director_Final/i.test(String(record?.filename||"")))return "before";return "after";};
    function renderResults() {
        state.results ||= [];
        const list=$(root,"[data-result-list]"), player=$(root,"[data-result-video]"), empty=$(root,"[data-result-empty]");
        const visible=state.results.map((record,index)=>({record,index})).filter(({record})=>resultKind(record)===resultView);
        $(root,"[data-result-count]").textContent=`${visible.length} 个`;
        $$(root,"[data-result-tab]").forEach(tab=>tab.classList.toggle("active",tab.dataset.resultTab===resultView));
        list.innerHTML=visible.length?visible.map(({record,index})=>`<article class="dh3-result-row ${record.id===previewResultId?"active":""}" data-result-row="${index}"><input type="checkbox" data-result-check="${index}" ${record.selected?"checked":""}><button type="button" data-result-preview="${index}"><b>${esc(record.segment_name||`分镜 ${Number(record.segment_index||0)+1}`)}</b><span>${Number(record.duration||0).toFixed(2)} 秒 · ${esc(record.filename||"视频")}</span></button></article>`).join(""):`<div class="dh3-result-list-empty">${resultView==="merged"?"暂无合并成片":"暂无生成视频；执行工作流后自动加入列表"}</div>`;
        $$ (list,"[data-result-check]").forEach(check=>check.onchange=async()=>{state.results[Number(check.dataset.resultCheck)].selected=check.checked;await save();renderResults();});
        $$ (list,"[data-result-preview]").forEach(button=>button.onclick=()=>{const record=state.results[Number(button.dataset.resultPreview)];previewResultId=record.id;player.dataset.resultId=record.id;player.src=resultUrl(record);player.hidden=false;empty.hidden=true;$(root,"[data-preview-title]").textContent=`${record.segment_name} · ${Number(record.duration||0).toFixed(2)} 秒`;player.onloadedmetadata=()=>{if(Number.isFinite(player.duration)&&player.duration>0&&Math.abs(Number(record.duration||0)-player.duration)>.01){record.duration=player.duration;save();renderResults();}};renderResults();});
        const current=state.results.find(record=>record.id===previewResultId&&resultKind(record)===resultView);
        if(current&&player.dataset.resultId!==current.id){player.dataset.resultId=current.id;player.src=resultUrl(current);player.hidden=false;empty.hidden=true;$(root,"[data-preview-title]").textContent=`${current.segment_name} · ${Number(current.duration||0).toFixed(2)} 秒`;}else if(!current){delete player.dataset.resultId;player.removeAttribute("src");player.load();player.hidden=true;empty.hidden=false;$(root,"[data-preview-title]").textContent="未选择";}
        $(root,"[data-result-all]").checked=!!visible.length&&visible.every(({record})=>record.selected);
    }
    const studioGraph=app.rootGraph||app.graph;
    const studioClass=String(node.comfyClass||node.type);
    const validateStudio=prompt=>{
        const graph=app.rootGraph||app.graph;
        const live=graph?.getNodeById?.(node.id)??graph?._nodes?.find(n=>String(n.id)===String(node.id));
        const project=live?.widgets?.find(w=>w.name==="project_id");
        if(graph!==studioGraph||live!==node||String(live?.comfyClass||live?.type)!==studioClass||
            ![NODE,MEDIA_NODE].includes(studioClass)||String(project?.value)!==String(generationProjectId))
            throw new Error("工作流、数字人节点或项目已切换，已停止原批次");
        if(prompt){
            const spec=prompt.output?.[String(node.id)];
            if(spec?.class_type!==studioClass||String(spec?.inputs?.project_id)!==String(generationProjectId))
                throw new Error("当前画布中的数字人节点或项目已改变，未提交其他项目");
        }
    };
    const collectVideoItems = (value, output=[]) => {
        if(Array.isArray(value)){for(const item of value)collectVideoItems(item,output);return output;}
        if(!value||typeof value!=="object")return output;
        if(value.filename&&/\.(mp4|webm|mov|mkv|gif|avi|m4v)$/i.test(String(value.filename))){output.push(value);return output;}
        for(const item of Object.values(value))collectVideoItems(item,output);
        return output;
    };
    const appendVideoResults = async (candidates,shot,completedPromptId) => {
        const projectId=state.id;
        if(!candidates.length)return 0;
        candidates=[...new Map(candidates.map(item=>[`${item.type||"output"}/${item.subfolder||""}/${item.filename}`,item])).values()];
        if(completedPromptId){
            if(ownsGeneration())showExecutionStage("裁剪补齐帧／封装视频中");
            try{const data=await jsonFetch(endpoint(state,"/results/finalize"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt_id:completedPromptId,node_id:String(node.id),items:candidates})});candidates=data.items;for(const warning of data.warnings||[])notify(warning,true);for(const item of candidates)if(item.warning)notify(item.warning,true);}
            catch(error){notify(`补帧裁剪失败，原视频已保留：${error.message}`,true);}
        }
        const latest=await jsonFetch(endpoint(state));
        if(state.id!==projectId||latest?.project?.id!==projectId)throw new Error("项目已切换，未写入其他项目");
        state=latest.project;normalizeAudioTracks();normalizeSegments();
        state.results ||= [];
        const resultSegmentIndex=state.segments.findIndex(item=>String(item.id)===String(shot.id));
        if(resultSegmentIndex<0)throw new Error("原分镜已删除，已保留生成视频");
        const segment=state.segments[resultSegmentIndex];let added=0,lastId="",changed=false;
        for(const item of candidates){
            const fingerprint=`${item.type||"output"}/${item.subfolder||""}/${item.filename}`,existing=state.results.find(record=>record.fingerprint===fingerprint);
            if(existing){if(completedPromptId&&Number(item.duration)>0){existing.duration=item.duration;existing.created=Date.now();const player=$(root,"[data-result-video]");if(player.dataset.resultId===existing.id)delete player.dataset.resultId;changed=true;}continue;}
            const id=newStudioId().replaceAll("-","").slice(0,12);
            state.results.push({id,fingerprint,filename:item.filename,subfolder:item.subfolder||"",type:item.type||"output",format:item.format||"video/mp4",segment_id:segment.id,segment_index:resultSegmentIndex,segment_name:`${String(resultSegmentIndex+1).padStart(2,"0")} - ${segment.name}`,duration:Number(item.duration)||Math.max(0,Number(segment.end||0)-Number(segment.start||0)),created:Date.now(),selected:false});lastId=id;added++;
        }
        if(added||changed){if(lastId)previewResultId=lastId;await save({throwOnError:true});renderResults();if(added)notify(`已加入 ${added} 个生成视频`);}
        return added;
    };
    let generationTotal=0,generationCompleted=0,generationPlan=[],generationProjectId="",generationOriginalId="",generationAdvancing=false,generationPromptId="";
    const completedPromptIds=new Set(),externalPending=new Set();
    const ownsGeneration=()=>generationActive&&generationOwnerToken&&node._dh3GenerationOwner===generationOwnerToken;
    const activeSceneNumber=()=>Number(generationPlan[Math.min(generationCompleted,generationPlan.length-1)]?.index??0)+1;
    const readComfyHistory=async id=>{
        const response=await api.fetchApi("/history/"+encodeURIComponent(id));
        if(!response.ok)throw new Error("无法读取 ComfyUI 生成记录");
        return await response.json();
    };
    const captureHistoryResults=async(promptId,entry,expected=null)=>{
        const graph=entry?.prompt?.[2]||{},spec=graph[String(node.id)],shot=spec?._meta?.xiantu_dhv3_shot;
        const index=Number(spec?.inputs?.segment_index??0);
        if(![NODE,MEDIA_NODE].includes(spec?.class_type)||!state||String(spec.inputs?.project_id)!==String(state.id)||
            !shot?.id||!Number.isInteger(index)||!state.segments.some(s=>String(s.id)===String(shot.id))||
            (expected&&(generationProjectId!==state.id||index!==expected.index||String(shot.id)!==String(expected.id)))){
            if(expected)throw new Error("完成记录与提交分镜不一致，未改写其他镜头");
            return null;
        }
        // A mixed video (for example, A's portrait and B's audio) must not be
        // trimmed to either project's duration. Also group duplicate file records.
        const videos=new Map(),owner=String(node.id);
        for(const [key,output] of Object.entries(entry.outputs||{})){
            const sources=studioOwners(graph,key);
            for(const item of collectVideoItems(output)){
                if((item.type&&item.type!=="output")||/preview/i.test(graph[key]?.class_type||""))continue;
                if(expected&&!/\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(item.filename))continue;
                const file=JSON.stringify([String(item.subfolder||"").replaceAll("\\","/"),item.filename]);
                if(!videos.has(file))videos.set(file,{item,owners:new Set()});
                for(const id of sources)videos.get(file).owners.add(id);
            }
        }
        const items=[];let shared=0;
        for(const {item,owners} of videos.values()){
            if(!owners.has(owner))continue;
            if(owners.size>1){shared++;continue;}
            items.push(item);
        }
        if(items.length)await appendVideoResults(items,shot,promptId);
        const projectId=state.id;
        const data=await jsonFetch(endpoint(state));
        if(closed||projectId!==state.id||data.project?.id!==projectId)return null;
        state=data.project;state.results||=[];normalizeAudioTracks();normalizeSegments();syncWidgets();renderScenes();
        const current=selected(),own=String(current?.id)===String(shot.id);
        if(own&&state.settings?.auto_optimize&&spec.class_type===NODE){
            if(current.optimization_engine==="qwen_local"&&current.optimized_prompt){
                promptView="optimized";
                notify("提示词优化完成，已显示在“优化后”页");
            }else if(current.optimization_engine==="direct"){
                promptView="original";
                notify("本地优化未完成，本次使用原始提示词，已保留原优化稿",true);
            }
        }
        renderForm();renderResults();
        if(shared){
            const message=shared+" 个视频由多个数字人节点共同输出，已保留原文件，未自动裁剪或归入本项目";
            notify(message,true);
            if(generationActive)appendRunLog(message);
            if(expected&&!items.length)throw new Error(message);
        }
        return items.length+shared;
    };
    // Unmanaged canvas submissions are only attributed after the server confirms
    // the prompt, original project, shot and output links in its completed history.
    const captureExternal=async promptId=>{
        if(!promptId||closed||generationActive||externalPending.has(promptId)||completedPromptIds.has(promptId))return;
        externalPending.add(promptId);
        try{
            for(let attempt=0;attempt<10;attempt++){
                if(attempt)await new Promise(resolve=>setTimeout(resolve,250));
                if(generationActive||closed)return;
                const entry=(await readComfyHistory(promptId))?.[promptId];
                if(generationActive||closed||entry?.status?.status_str==="error")return;
                if(!entry?.status?.completed)continue;
                if(await captureHistoryResults(promptId,entry)!==null)completedPromptIds.add(promptId);
                return;
            }
        }catch(error){notify("读取生成视频失败："+error.message,true);}
        finally{externalPending.delete(promptId);}
    };
    const captureResult=({detail})=>{
        if(!generationActive&&state&&detail?.prompt_id&&collectVideoItems(detail.output).length)
            return captureExternal(String(detail.prompt_id));
    };
    const restoreGenerationSelection=async()=>{
        if(!state||generationProjectId!==state.id)return;
        const index=state.segments.findIndex(s=>String(s.id)===String(generationOriginalId));
        if(index>=0)state.selected_segment=index;
        syncWidgets();await save();render();
    };
    let missingTaskChecks=0;
    const watchGeneration=promptId=>{
        clearInterval(generationHistoryTimer);
        generationHistoryTimer=setInterval(()=>{void generationSucceeded({detail:{prompt_id:promptId}});},1500);
    };
    const checkGenerationStop=()=>{if(generationStopRequested)throw new Error("用户停止生成");};
    const requestGenerationStop=async()=>{
        generationStopRequested=true;
        cleanupController?.abort();
        clearInterval(generationHistoryTimer);generationHistoryTimer=0;
        setGenerationState("stopping",generationPercent,"正在停止生成…");
        const promptId=generationPromptId;
        // Submission may still be saving or awaiting a prompt id. Its own
        // checkpoints finish cancellation once that pending request resolves.
        if(!promptId)return;
        const response=await api.fetchApi("/queue");
        if(!response.ok)throw new Error("读取待停止任务失败");
        let queue=await response.json();
        const pending=(queue.queue_pending||[]).some(item=>String(item?.[1])===promptId);
        if(pending){
            const removed=await api.fetchApi("/queue",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({delete:[promptId]})});
            if(!removed.ok)throw new Error("取消排队任务失败");
            const latest=await api.fetchApi("/queue");
            if(!latest.ok)throw new Error("读取任务停止状态失败");
            queue=await latest.json();
        }
        const running=(queue.queue_running||[]).some(item=>String(item?.[1])===promptId);
        if(running){
            const interrupted=await api.fetchApi("/interrupt",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt_id:promptId})});
            if(!interrupted.ok)throw new Error("停止当前任务失败");
        }
        setGenerationState("idle",generationPercent,"已停止生成");
        if(node._dh3GenerationOwner===generationOwnerToken)node._dh3GenerationOwner="";
        await restoreGenerationSelection().catch(()=>{});
    };
    const stopGeneration=async()=>{
        try{await requestGenerationStop();}
        catch(error){
            generationStopRequested=false;
            if(generationPromptId&&ownsGeneration()){
                missingTaskChecks=0;
                watchGeneration(generationPromptId);
                setGenerationState("running",generationPercent,"停止请求失败，已恢复跟踪："+error.message);
                notify("停止请求失败，已恢复跟踪："+error.message,true);
            }else throw error;
        }
    };
    const submitGenerationAt=async position=>{
        checkGenerationStop();
        clearInterval(generationHistoryTimer);generationHistoryTimer=0;generationPromptId="";generationObservedPrompt="";generationEarlyEvents=[];activeExecutionNode=null;
        missingTaskChecks=0;
        const shot=generationPlan[position],segmentIndex=shot?.index;
        const validateShot=prompt=>{
            validateStudio(prompt);
            const current=state.segments[segmentIndex];
            if(state.id!==generationProjectId||!shot?.id||!current||current.id!==shot.id||
                Number(current.start)!==shot.start||Number(current.end)!==shot.end)
                throw new Error("排队后项目、分镜或时间范围已改变，请核对后重新提交");
        };
        validateShot();
        state.selected_segment=segmentIndex;syncWidgets();await save({throwOnError:true});renderScenes();renderForm();checkGenerationStop();
        // Save responses and delayed UI events are allowed to refresh state,
        // but the hidden Comfy widget must be locked to this exact queue item.
        if(segmentWidget)segmentWidget.value=segmentIndex;
        node.setDirtyCanvas?.(true,true);
        setGenerationState("submitting",0,`正在提交实际分镜 ${segmentIndex+1}（批次 ${position+1}/${generationTotal}）· 0%`);
        checkGenerationStop();validateShot();
        directorTools.applyMarks();
        // Discover the serialized branch first so unrelated workflows never advance
        // their seed controls. Serialize again after beforeQueued mutates seed widgets.
        const build=async()=>{
            checkGenerationStop();validateShot();
            const graph=await app.graphToPrompt();
            checkGenerationStop();validateShot(graph);
            return studioPrompt(graph,node.id,generationProjectId,segmentIndex,shot);
        };
        let prompt=await build();
        const participants=widgetNodes(studioGraph,prompt.output);
        if(participants.some(n=>n.widgets?.some(w=>typeof w.beforeQueued==="function"))){
            studioWidgets(participants,"beforeQueued");
            const initial=Object.keys(prompt.output);
            prompt=await build();
            if(initial.length!==Object.keys(prompt.output).length||initial.some(id=>!Object.hasOwn(prompt.output,id)))
                throw new Error("工作流连线已改变，请核对后重新提交");
        }
        checkGenerationStop();validateShot(prompt);
        const queued=await api.queuePrompt(0,prompt);
        generationPromptId=String(queued?.prompt_id||queued?.promptId||"");
        if(!generationPromptId)throw new Error("本次提交没有返回任务编号，已停止推进，未认领其他任务");
        try{studioWidgets(participants,"afterQueued");}
        catch(error){notify("任务已提交，控件更新失败："+error.message,true);}
        const errors=Object.keys(queued.node_errors||{});
        if(errors.length&&!generationStopRequested){
            completedPromptIds.add(generationPromptId);
            throw new Error("工作流部分节点校验失败，未推进下一分镜。请检查节点 "+errors.join("、"));
        }
        const earlyEvents=generationEarlyEvents;generationEarlyEvents=[];
        if(generationStopRequested){await stopGeneration();return;}
        setGenerationState("running",0,`实际分镜 ${segmentIndex+1}（批次 ${position+1}/${generationTotal}）· 等待采样 0%`);
        const promptId=generationPromptId;
        // Recover completion/result events lost during submission or reconnect.
        for(const detail of earlyEvents)generationInternalProgress({detail});
        watchGeneration(promptId);
        void generationSucceeded({detail:{prompt_id:promptId}});
    };
    let generationObservedPrompt="";
    const matchesGenerationEvent=detail=>ownsGeneration()&&!generationStopRequested&&generationPromptId&&(String(detail?.prompt_id||generationObservedPrompt)===generationPromptId);
    const executionLabel=id=>{
        const target=node.graph?.getNodeById?.(Number(id))||(node.graph?._nodes||[]).find(item=>String(item.id)===String(id));
        const type=String(target?.comfyClass||target?.type||""),title=String(target?.title||type||`节点 ${id}`);
        let phase="执行节点中";
        if(String(id)===String(node.id))phase="导演台准备参考条件";
        else if(/VAEDecode|VAE.*Decode|VSRDecode/i.test(type))phase=/audio|音频/i.test(title+type)?"音频解码中":"视频解码中";
        else if(/Sampler|Sampling/i.test(type))phase="采样中";
        else if(/Upscal/i.test(type))phase="放大处理中";
        else if(/CreateVideo|Save|VideoCombine|Video.*Encode/i.test(type))phase="视频编码／保存中";
        else if(/Loader|Load.*Model/i.test(type))phase="模型／编码器加载中";
        return {phase,title};
    };
    const showExecutionStage=(phase,detail="",value=0,max=0)=>{const known=Number(max)>0,percent=known?Math.max(0,Math.min(100,Number(value)/Number(max)*100)):0;setGenerationState("running",percent,`实际分镜 ${activeSceneNumber()}（批次 ${Math.min(generationCompleted+1,generationTotal)}/${generationTotal}）· ${phase}${known?` ${value}/${max} · ${Math.round(percent)}%`:""}${detail?` · ${detail}`:""}`);if(!known)$(root,"[data-run-progress]").removeAttribute("value");};
    const generationStarted = ({detail}) => {generationObservedPrompt=String(detail?.prompt_id||"");if(matchesGenerationEvent(detail))showExecutionStage("开始执行工作流");};
    const generationProgress = ({detail}) => {if(!matchesGenerationEvent(detail))return;const id=detail?.node??activeExecutionNode;if(id==null)return;activeExecutionNode=id;const label=executionLabel(id);showExecutionStage(label.phase,label.title,Number(detail?.value||0),Number(detail?.max||0));};
    const generationExecuting = ({detail}) => {if(!matchesGenerationEvent(detail))return;const id=detail&&typeof detail==="object"?detail.node??detail.display_node:detail;if(id!=null){activeExecutionNode=id;const label=executionLabel(id);showExecutionStage(label.phase,label.title);}};
    const generationInternalProgress = ({detail}) => {
        if(!ownsGeneration()||generationStopRequested||String(detail?.project_id)!==String(state.id)||String(detail?.node)!==String(node.id))return;
        if(!generationPromptId){if(generationEarlyEvents.length<100)generationEarlyEvents.push(detail);return;}
        if(String(detail.prompt_id)!==generationPromptId||Number(detail.segment_index)!==activeSceneNumber()-1)return;
        activeExecutionNode=detail.node;showExecutionStage(detail.phase,detail.detail||"");
    };
    const generationProgressState=({detail})=>{if(!matchesGenerationEvent(detail))return;for(const [id,item] of Object.entries(detail?.nodes||{})){if(item.prompt_id!=null&&String(item.prompt_id)!==generationPromptId)continue;if(item.state!=="running")continue;const key=item.display_node_id??item.node_id??id;generationProgress({detail:{prompt_id:generationPromptId,node:key,value:item.value,max:Number(item.max)>1||Number(item.value)>0?item.max:0}});}};
    const generationSucceeded = async({detail}) => {
        const promptId=String(detail?.prompt_id||"");
        if(!generationActive&&promptId)return captureExternal(promptId);
        if(!ownsGeneration()||generationStopRequested||generationAdvancing)return;
        if(!promptId||promptId!==generationPromptId||completedPromptIds.has(promptId))return;
        generationAdvancing=true;
        const expected=generationPlan[generationCompleted];
        const finishedIndex=expected.index;
        try{
            let entry;
            try{entry=(await readComfyHistory(promptId))?.[promptId];}catch{return;}
            if(!ownsGeneration()||generationStopRequested||promptId!==generationPromptId)return;
            if(!entry){
                let queue;
                try{
                    const response=await api.fetchApi("/queue");
                    if(!response.ok)return;
                    queue=await response.json();
                }catch{return;}
                if(!ownsGeneration()||generationStopRequested||promptId!==generationPromptId)return;
                if(!Array.isArray(queue.queue_running)||!Array.isArray(queue.queue_pending))return;
                if([...queue.queue_running,...queue.queue_pending].some(item=>String(item?.[1])===promptId)){
                    missingTaskChecks=0;return;
                }
                if(++missingTaskChecks<4)return;
                try{entry=(await readComfyHistory(promptId))?.[promptId];}catch{return;}
                if(!ownsGeneration()||generationStopRequested||promptId!==generationPromptId)return;
                if(!entry)throw new Error("任务已离开队列且无完成记录，可能已被移除，请检查后重试");
            }
            missingTaskChecks=0;
            const messages=entry.status?.messages||[];
            const failure=messages.find(item=>item?.[0]==="execution_error"||item?.[0]==="execution_interrupted");
            if(entry.status?.status_str==="error"||failure){await generationFailed({detail:{...failure?.[1],prompt_id:promptId}});return;}
            if(entry.status?.completed!==true&&!messages.some(item=>item?.[0]==="execution_success"))return;
            const found=await captureHistoryResults(promptId,entry,expected);
            if(!ownsGeneration()||generationStopRequested||promptId!==generationPromptId)return;
            if(!found)throw new Error("工作流已执行，但本分镜没有已保存的视频，请检查视频保存节点");
            completedPromptIds.add(promptId);
            if(generationStopRequested)return;setGenerationState("running",100,`实际分镜 ${finishedIndex+1}（批次 ${generationCompleted+1}/${generationTotal}）· 采样 100%`);
            generationCompleted=Math.min(generationTotal,generationCompleted+1);
            const cleanup=runSettings();
            if(generationCompleted%Math.max(1,Number(cleanup.every)||1)===0&&(cleanup.cache||cleanup.vram||cleanup.models)){
                showExecutionStage("清理缓存／卸载资源中");
                const controller=new AbortController();cleanupController=controller;
                try{const data=await jsonFetch('/xiantu/dhv3/cleanup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(cleanup),signal:controller.signal});if(data.warnings?.length)appendRunLog(data.warnings.join('；'));}
                catch(error){if(!generationStopRequested)appendRunLog(`资源清理：${error.message}`);}
                finally{if(cleanupController===controller)cleanupController=null;}
                if(generationStopRequested)return;
            }
            if(generationCompleted>=generationTotal){setGenerationState("success",100,`全部 ${generationTotal} 个分镜生成完成 · 100%`);await restoreGenerationSelection();}
            else{await submitGenerationAt(generationCompleted);}
        }catch(error){if(generationStopRequested){setGenerationState("idle",generationPercent,"已停止生成");await restoreGenerationSelection().catch(()=>{});return;}setGenerationState("error",generationPercent,`生成记录保存或下一分镜提交失败：${error.message}`);await restoreGenerationSelection().catch(()=>{});}
        finally{generationAdvancing=false;}
    };
    const generationFailed = async({detail}) => {if(!ownsGeneration()||generationStopRequested)return;const promptId=String(detail?.prompt_id||"");if(!promptId||promptId!==generationPromptId)return;setGenerationState("error",generationPercent,detail?.exception_message?`生成失败：${detail.exception_message}`:`实际分镜 ${activeSceneNumber()} 生成失败`);await restoreGenerationSelection().catch(()=>{});};
    function renderForm() {
        const segment = selected();
        const activeModel=mediaBackend||String(state.settings.model_profile||"h3");
        $$(root,"[data-model-profile]").forEach(button=>button.classList.toggle("active",button.dataset.modelProfile===activeModel));
        $(root,"[data-range]").textContent = `${Number(segment.start).toFixed(2)} s – ${Number(segment.end).toFixed(2)} s`;
        $(root,"[data-range-duration]").textContent = `时长 ${Math.max(0,segment.end-segment.start).toFixed(2)} 秒`;
        renderPrompt();
        $(root,"[data-auto-optimize]").checked = !!state.settings.auto_optimize;
        $(root,"[data-original-count]").textContent = String(promptView==="optimized"?segment.optimized_prompt||"":segment.original_prompt||"").length;
        $$(root,"[data-opt-setting]").forEach(el=>{
            const key=el.dataset.optSetting;
            const fallback={llm_model:"Qwen3.8-27B-Q4_K_M.gguf",vision_model:"mmproj-F16.gguf",reasoning_effort:"medium",max_tokens:8192,video_sample_frames_per_sec:2,seed:0,think_mode:false,force_unload_model:true}[key];
            const value=state.settings[key] ?? fallback;
            if(el.type==="checkbox")el.checked=!!value;else el.value=String(value);
        });
        if(!Number.isFinite(Number(state.settings.megapixels)))state.settings.megapixels="0.6";
        $$ (root,"[data-setting]").forEach(el => el.value = String(state.settings[el.dataset.setting]));
        const megapixels=$(root,'[data-setting="megapixels"]');
        [...megapixels.options].forEach(option => {
            const value=Number(option.value).toFixed(1);
            option.value=value;
            option.textContent=`${value} MP · ${resolutionFor(value)}`;
        });
        megapixels.value=Number(state.settings.megapixels).toFixed(1);
        $(root,"[data-ref-size]").value = state.settings.reference_size || "max";
        $(root,"[data-fps]").value = String(state.settings.fps || 24);
        $(root,"[data-filename-prefix]").value = String(state.settings.filename_prefix || "");
        $(root,"[data-summary]").textContent = `ⓘ 当前分镜：${String(state.selected_segment+1).padStart(2,"0")} - ${segment.name}　 音频时长：${Number(state.duration||0).toFixed(2)} 秒　 画幅：${state.settings.aspect.split(" ")[0]}　 尺寸：${state.settings.width} × ${state.settings.height}`;
    }
    function drawWave() {
        const viewportWidth=Math.max(1,waveWrap.clientWidth);waveStage.style.width=`${Math.max(viewportWidth,Math.round(viewportWidth*zoom))}px`;waveWrap.classList.toggle("is-zoomed",zoom>1.001);
        const rect = canvas.getBoundingClientRect();
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, rect.width * ratio); canvas.height = Math.max(1, rect.height * ratio);
        context.setTransform(ratio,0,0,ratio,0,0);
        const w=rect.width,h=rect.height, timeline=28, waveH=h-timeline;
        context.clearRect(0,0,w,h); context.fillStyle="#08161e"; context.fillRect(0,0,w,h);
        const duration = state?.duration || decoded?.duration || 0;
        if (!decoded || !duration) { renderCutHandles(); return; }
        const channel = decoded.getChannelData(0), sampleRate=Number(decoded.sampleRate||44100);
        context.fillStyle="#102b36"; context.fillRect(0,0,w,waveH);
        context.fillStyle="#4dabb2";
        for(let x=0;x<w;x++) { let min=0,max=0;const start=Math.max(0,Math.floor(x/w*duration*sampleRate)),finish=Math.min(channel.length,Math.ceil((x+1)/w*duration*sampleRate));if(finish>start){min=1;max=-1;for(let j=start;j<finish;j++){const v=channel[j];min=Math.min(min,v);max=Math.max(max,v);}}const y1=(1+min)*waveH/2,y2=(1+max)*waveH/2;context.fillRect(x,y1,1,Math.max(1,y2-y1)); }
        audioTracks().forEach((track,index)=>{const x=Number(track.offset||0)/duration*w;context.strokeStyle=index===state.selected_audio_track?"#f4bf72":"#628e9e";context.lineWidth=1;context.beginPath();context.moveTo(x,0);context.lineTo(x,waveH);context.stroke();context.fillStyle="#a8c6d0";context.font='12px "Segoe UI", "Microsoft YaHei", sans-serif';context.textAlign="left";context.fillText(`${index+1} ${track.name||"音频片段"}`,Math.min(w-90,x+30),waveH-5);});
        const segment=selected(), left=(segment.start/duration)*w, right=(segment.end/duration)*w;
        context.fillStyle="rgba(65,166,158,.12)"; context.fillRect(left,0,Math.max(1,right-left),waveH);
        context.strokeStyle="#5ac4b9"; context.lineWidth=1; context.beginPath(); context.moveTo(left,0);context.lineTo(left,h);context.moveTo(right,0);context.lineTo(right,h);context.stroke();
        context.fillStyle="#0a171f";context.fillRect(0,waveH,w,timeline);context.strokeStyle="#294855";context.beginPath();context.moveTo(0,waveH+.5);context.lineTo(w,waveH+.5);context.stroke();
        context.font='13px "Segoe UI", "Microsoft YaHei", sans-serif';context.fillStyle="#83a9b8";context.textAlign="center";
        const visibleSeconds=duration/zoom,step=visibleSeconds>60?10:visibleSeconds>20?5:visibleSeconds>8?1:.5;for(let t=0;t<=duration+.0001;t+=step){const x=t/duration*w;context.fillRect(x,waveH,1,7);context.fillText(time(t),Math.max(32,Math.min(w-32,x)),waveH+20);}
        if(showMarkers){ context.fillStyle="#17454c";context.fillRect(left+3,3,Math.max(72,right-left-6),20);context.fillStyle="#c8e9e4";context.font='500 12px "Segoe UI", "Microsoft YaHei", sans-serif';context.fillText(`分镜 ${state.selected_segment+1}  ${time(segment.start)} – ${time(segment.end)}`,Math.min(w-70,left+Math.max(45,(right-left)/2)),17); }
        renderCutHandles();positionWaveLine(playheadLine,pinnedTime);
    }
    const pointerTime = event => {const rect=canvas.getBoundingClientRect();return Math.max(0,Math.min(state?.duration||0,(event.clientX-rect.left)/Math.max(1,rect.width)*(state?.duration||0)));};
    const positionWaveLine = (line,second) => {const duration=state?.duration||0;if(!duration)return;line.style.left=`${Math.max(0,Math.min(100,second/duration*100))}%`;const label=line.querySelector("span");if(label)label.textContent=time(second);};
    const scrollWaveToTime=second=>{
        if(!(state?.duration>0))return;
        const width=waveWrap.clientWidth,totalWidth=waveStage.scrollWidth;
        waveWrap.scrollLeft=Math.max(0,Math.min(totalWidth-width,second/state.duration*totalWidth-width/2));
    };
    const selectSegment=index=>{
        const playing=!audio.paused&&!audio.ended;
        state.selected_segment=Math.max(0,Math.min(state.segments.length-1,index));syncWidgets();render();
        if(state.duration>0){const start=Number(selected().start||0);seekAudio(start,playing);requestAnimationFrame(()=>scrollWaveToTime(start));}
    };
    function renderCutHandles(){
        const host=$(root,"[data-cut-handles]");host.replaceChildren();
        const duration=state?.duration||0;if(!duration)return;
        const current=selected();
        const addBoundaryHandle=(kind,value)=>{
            const handle=document.createElement("div");
            handle.className=`dh3-boundary-handle ${kind}`;
            handle.style.left=`${Math.max(0,Math.min(100,value/duration*100))}%`;
            handle.innerHTML=`<span>${kind==="start"?"开始":"结束"} ${time(value)}</span>`;
            handle.title=kind==="start"?"拖动修改当前分镜开始时间":"拖动修改当前分镜结束时间";
            handle.onpointerdown=event=>{
                event.preventDefault();event.stopPropagation();
                const segmentIndex=state.selected_segment;
                const original=Number(state.segments[segmentIndex]?.[kind]||0);
                const linkedCut=(state.audio_cuts||[]).findIndex(c=>Math.abs(Number(c)-original)<.03);
                const move=moveEvent=>{
                    const segment=state.segments[segmentIndex];if(!segment)return;
                    const rect=waveStage.getBoundingClientRect();
                    let nextValue=Math.max(0,Math.min(duration,(moveEvent.clientX-rect.left)/Math.max(1,rect.width)*duration));
                    if(kind==="start"){
                        const previous=state.segments[segmentIndex-1];
                        nextValue=Math.min(Number(segment.end)-.05,Math.max(previous?Number(previous.start)+.05:0,nextValue));
                        segment.start=nextValue;if(previous)previous.end=nextValue;
                    }else{
                        const following=state.segments[segmentIndex+1];
                        if(following&&segmentIndex+1===state.segments.length-1)following.end=duration;
                        nextValue=Math.max(Number(segment.start)+.05,Math.min(following?Number(following.end)-.05:duration,nextValue));
                        segment.end=nextValue;if(following)following.start=nextValue;
                    }
                    if(linkedCut>=0)state.audio_cuts[linkedCut]=nextValue;
                    pinnedTime=nextValue;
                    renderScenes();renderForm();drawWave();
                };
                const up=async()=>{window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",up);syncWidgets();await save();};
                window.addEventListener("pointermove",move);window.addEventListener("pointerup",up);
            };
            host.appendChild(handle);
        };
        addBoundaryHandle("start",Number(current.start)||0);
        addBoundaryHandle("end",Number(current.end)||0);
        state.audio_cuts ||= [];state.audio_cuts.sort((a,b)=>a-b);
        state.audio_cuts.forEach((cut,index)=>{const handle=document.createElement("div");handle.className=`dh3-cut-handle${index===selectedCutIndex?" selected":""}`;handle.style.left=`${cut/duration*100}%`;handle.innerHTML=`<span>${time(cut)}</span>`;handle.title="拖动调整切点；双击删除切点";handle.onclick=event=>{event.stopPropagation();selectedCutIndex=index;seekAudio(Number(cut),false);renderCutHandles();};handle.ondblclick=async event=>{event.stopPropagation();state.audio_cuts.splice(index,1);selectedCutIndex=-1;await save();drawWave();};handle.onpointerdown=event=>{event.preventDefault();event.stopPropagation();selectedCutIndex=index;const move=moveEvent=>{const rect=waveStage.getBoundingClientRect();const value=Math.max(.01,Math.min(duration-.01,(moveEvent.clientX-rect.left)/rect.width*duration));state.audio_cuts[index]=value;state.audio_cuts.sort((a,b)=>a-b);pinnedTime=value;drawWave();};const up=async()=>{window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",up);await save();};window.addEventListener("pointermove",move);window.addEventListener("pointerup",up);};host.appendChild(handle);});
    }
    async function addCut(){
        const duration=Number(state?.duration||0),value=Number.isFinite(pinnedTime)?pinnedTime:Number(audio.currentTime||0);
        const index=state?.segments?.findIndex(segment=>value>Number(segment.start)+.01&&value<Number(segment.end)-.01)??-1;
        if(!duration||index<0)return notify("请先把播放游标放到分镜内部的切分位置",true);
        const current=state.segments[index],next={id:newStudioId().replaceAll("-","").slice(0,12),start:value,end:Number(current.end),refs:[],original_prompt:"",optimized_prompt:""};
        current.end=value;
        state.segments.splice(index+1,0,next);state.selected_segment=index+1;
        state.audio_cuts ||= [];
        if(!state.audio_cuts.some(c=>Math.abs(Number(c)-value)<.02))state.audio_cuts.push(value);
        state.audio_cuts.sort((a,b)=>a-b);selectedCutIndex=state.audio_cuts.findIndex(c=>Math.abs(Number(c)-value)<.02);
        normalizeSegments();syncWidgets();await save();render();notify(`已在 ${time(value)} 切分并新增分镜`);
    }
    const render = () => { directorTools.syncMarks();renderScenes(); renderAudioTracks(); renderForm(); renderThumbs(); renderAssetLibrary(); renderResults(); $(root,"[data-wave-empty]").hidden=!!decoded; requestAnimationFrame(drawWave); };
    const addSegment = async (position, source=null) => {
        const base=source || selected(), duration=state.duration||0, start=base ? base.end : 0, end=Math.min(duration,start+Math.max(.1,Math.min(5,duration-start)));
        const item={id:newStudioId().replaceAll("-","").slice(0,12),name:`分镜 ${String(state.segments.length+1).padStart(2,"0")}`,start,end,refs:source?[...(source.refs||[])]:[],original_prompt:source?.original_prompt||"",optimized_prompt:source?.optimized_prompt||""};
        state.segments.splice(position,0,item);state.selected_segment=position;normalizeSegments();await save();render();
    };
    const addSegmentFromAudio = async () => {
        const duration=Number(state.duration||0),current=selected(),currentIndex=Number(state.selected_segment||0);
        if(!duration||!current)return notify("请先上传音频",true);
        const cuts=[...(state.audio_cuts||[])].map(Number).filter(value=>value>.01&&value<duration-.05).sort((a,b)=>a-b);
        const selectedCut=selectedCutIndex>=0?Number(state.audio_cuts?.[selectedCutIndex]):NaN;
        let split=Number.isFinite(selectedCut)?selectedCut:Number(pinnedTime||audio.currentTime||0);
        if(!(split>Number(current.start)+.01))split=cuts.find(value=>value>Number(current.start)+.01)??NaN;
        if(!Number.isFinite(split)||split>=duration-.05)return notify("请先在当前分镜之后选择一个有效切点（末段至少保留 0.05 秒）",true);
        if(state.segments.some((segment,index)=>index!==currentIndex&&Math.abs(Number(segment.start)-split)<.02))return notify(`已有分镜从 ${time(split)} 开始`,true);
        const oldEnd=Number(current.end||0);
        const nextCut=cuts.find(value=>value>split+.01);
        const end=oldEnd>split+.01?oldEnd:(nextCut??duration);
        current.end=split;
        const item={id:newStudioId().replaceAll("-","").slice(0,12),name:`分镜 ${String(state.segments.length+1).padStart(2,"0")}`,start:split,end,refs:[],avatar_refs:[],scene_refs:[],library_refs:[],original_prompt:"",optimized_prompt:""};
        state.segments.splice(currentIndex+1,0,item);state.selected_segment=currentIndex+1;normalizeSegments();syncWidgets();await save();render();notify(`已从 ${time(split)} 接续新建分镜；上一分镜结束时间已同步`);
    };
    const addSegmentsFromText = async () => {
        const source=(selected().original_prompt||"").trim();
        if(!source)return notify("请先在原始提示词中输入分镜内容",true);
        const parts=source.split(/(?:\r?\n){2,}|\r?\n|(?<=[。！？!?；;])\s+/).map(value=>value.trim()).filter(Boolean);
        if(!parts.length)return notify("没有识别到可用的分镜文本",true);
        const duration=Number(state.duration||0), length=duration>0?duration/parts.length:5;
        state.segments=parts.map((text,index)=>({id:newStudioId().replaceAll("-","").slice(0,12),name:`分镜 ${String(index+1).padStart(2,"0")}`,start:duration>0?index*length:index*5,end:duration>0?(index+1)*length:(index+1)*5,refs:[],avatar_refs:[],scene_refs:[],library_refs:[],original_prompt:text,optimized_prompt:""}));
        state.selected_segment=0;await save();render();notify(`已按文本生成 ${parts.length} 个分镜`);
    };
    async function uploadAudio(file, mode="add") {
        if (!file) return;
        const isAudio = String(file.type || "").toLowerCase().startsWith("audio/") || /\.(aac|aif|aiff|flac|m4a|mp3|ogg|opus|wav|wma)$/i.test(String(file.name || ""));
        if (!isAudio) return notify("请拖入有效的音频文件", true);
        notify("正在上传音频…");
        const form=new FormData();form.append("file",file,file.name);form.append("mode",mode);if(mode==="replace"&&selectedAudioTrack()?.id)form.append("track_id",selectedAudioTrack().id);
        try {
            const data=await jsonFetch(endpoint(state,"/audio"),{method:"POST",body:form});
            state=data.project;normalizeAudioTracks();selectedCutIndex=-1;
            const uploaded=await decodeAudio(await file.arrayBuffer());
            const track=selectedAudioTrack();if(track)track.duration=uploaded.duration;
            decoded=uploaded;
            await save();pinnedTime=Number(selectedAudioTrack()?.offset||0);
            // A single uploaded/replaced track can be played and drawn from the
            // local file immediately.  Do not discard it and synchronously
            // download/decode the same long file again.
            if(audioTracks().length===1)await loadSelectedAudioTrack({keepDecoded:true,localFile:file});
            else await loadSelectedAudioTrack();
            render();notify(mode==="replace"?"当前音频片段已替换":"音频片段已接到上一段后面");
        }
        catch(error){notify(error.message,true);}
    }
    async function uploadRefs(files, targetIndex=pendingRefSegmentIndex) {
        if(!files.length)return;const lockedIndex=Math.max(0,Math.min(Number(targetIndex)||0,state.segments.length-1));notify(`正在上传${refLabels.current}…`);const form=new FormData();form.append("segment_index",String(lockedIndex));form.append("kind","current");form.append("reference_scope","segment");[...files].slice(0,9).forEach((file,i)=>form.append(`file_${i}`,file,file.name));
        try{await save({throwOnError:true});const data=await jsonFetch(endpoint(state,"/refs"),{method:"POST",body:form});state=data.project;state.selected_segment=lockedIndex;syncWidgets();await save();render();notify("参考图已上传到分镜 "+(lockedIndex+1));}catch(error){notify(error.message,true);}
    }
    async function init() {
        try {
            if(projectWidget?.value){
                try {
                    const data=await jsonFetch(`/xiantu/dhv3/projects/${encodeURIComponent(projectWidget.value)}`);
                    state=data.project;
                } catch (_missingProject) {
                    const data=await jsonFetch("/xiantu/dhv3/projects",{method:"POST"});
                    state=data.project;
                }
            } else {
                const data=await jsonFetch("/xiantu/dhv3/projects",{method:"POST"});
                state=data.project;
            }
            state.audio_cuts ||= [];
            state.results ||= [];
            state.assets ||= [];
            state.segments ||= [];
            if(mediaBackend){
                state.settings ||= {};
                if(!state.settings.model_profile || state.settings.model_profile==="h3")state.settings.fps=25;
                state.settings.model_profile=mediaBackend;
            }
            normalizeAudioTracks();
            state.segments.forEach(segment=>{segment.refs=[...(segment.refs||[]),...(segment.avatar_refs||[]),...(segment.scene_refs||[]),...(segment.library_refs||[])].slice(0,9);delete segment.avatar_refs;delete segment.scene_refs;delete segment.library_refs;});
            normalizeSegments();
            syncAssetFilesFromState();
            syncWidgets();
            await loadSelectedAudioTrack();
            render();syncRunSettings();
        } catch(error){notify(`加载项目失败：${error.message}`,true);}
    }

    const closeStudio=()=>{directorTools.closeDialogs();if(generationActive){root.hidden=true;return;}closed=true;clearInterval(hardwareClock);clearInterval(runClock);cancelAnimationFrame(playFrame);cancelAnimationFrame(zoomFrame);clearTimeout(generationResetTimer);clearInterval(generationPulseTimer);if(localAudioUrl)URL.revokeObjectURL(localAudioUrl);audioContext?.close?.();api.removeEventListener?.("executed",captureResult);api.removeEventListener?.("execution_start",generationStarted);api.removeEventListener?.("progress",generationProgress);api.removeEventListener?.("progress_state",generationProgressState);api.removeEventListener?.("xiantu_dhv3_progress",generationInternalProgress);api.removeEventListener?.("executing",generationExecuting);api.removeEventListener?.("execution_success",generationSucceeded);api.removeEventListener?.("execution_error",generationFailed);api.removeEventListener?.("execution_interrupted",generationFailed);if(node._dh3Studio===root)node._dh3Studio=null;directorTools.dispose();root.remove();};
    root._close=closeStudio;
    $(root,"[data-close]").onclick=closeStudio;
    api.addEventListener("executed",captureResult);
    api.addEventListener("execution_start",generationStarted);
    api.addEventListener("progress",generationProgress);
    api.addEventListener("progress_state",generationProgressState);
    api.addEventListener("xiantu_dhv3_progress",generationInternalProgress);
    $(root,"[data-run-settings-toggle]").onclick=()=>{const panel=$(root,"[data-run-settings]");panel.hidden=!panel.hidden;$(root,"[data-run-settings-toggle]").setAttribute("aria-expanded",String(!panel.hidden));};
    for(const key of ['cache','vram','models'])$(root,`[data-cleanup-${key}]`).onchange=event=>saveRunSetting(key,event.target.checked);
    $(root,"[data-cleanup-every]").onchange=event=>saveRunSetting('every',Math.max(1,Math.min(99,Math.round(Number(event.target.value)||1))));
    $(root,"[data-monitor-hardware]").onchange=event=>saveRunSetting('monitorHardware',event.target.checked);
    api.addEventListener("executing",generationExecuting);
    api.addEventListener("execution_success",generationSucceeded);
    api.addEventListener("execution_error",generationFailed);
    api.addEventListener("execution_interrupted",generationFailed);
    const audioFile=nativeFileInput("audio/*",true,"data-audio-file");
    $(root,"[data-audio-upload]").onclick=()=>{audioFile.dataset.mode="add";audioFile.click();};$(root,"[data-audio-replace]").onclick=()=>{if(!selectedAudioTrack())return notify("请先上传或选择一条音轨",true);audioFile.dataset.mode="replace";audioFile.click();};audioFile.onchange=async()=>{const files=[...(audioFile.files||[])],mode=audioFile.dataset.mode||"add";audioFile.value="";if(mode==="replace")return uploadAudio(files[0],"replace");for(const file of files)await uploadAudio(file,"add");};
    const draggedAudios = transfer => [...(transfer?.files || [])].filter(file => String(file.type || "").toLowerCase().startsWith("audio/") || /\.(aac|aif|aiff|flac|m4a|mp3|ogg|opus|wav|wma)$/i.test(String(file.name || "")));
    const draggedAudio = transfer => draggedAudios(transfer)[0];
    waveWrap.ondragenter=event=>{if(!draggedAudio(event.dataTransfer)&&![...(event.dataTransfer?.items||[])].some(item=>item.kind==="file"&&String(item.type||"").startsWith("audio/")))return;event.preventDefault();waveWrap.classList.add("is-audio-dragover");};
    waveWrap.ondragover=event=>{event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect="copy";waveWrap.classList.add("is-audio-dragover");};
    waveWrap.ondragleave=event=>{if(!waveWrap.contains(event.relatedTarget))waveWrap.classList.remove("is-audio-dragover");};
    waveWrap.ondrop=async event=>{event.preventDefault();waveWrap.classList.remove("is-audio-dragover");const file=draggedAudio(event.dataTransfer);if(!file)return notify("请拖入有效的音频文件",true);await uploadAudio(file,selectedAudioTrack()?"replace":"add");};
    const refFile=nativeFileInput("image/png,image/jpeg,image/webp",true,"data-ref-file");$(root,"[data-ref-drop]").onclick=event=>{if(event.target.closest("figure,button,label,input"))return;pendingRefSegmentIndex=state.selected_segment;refFile.click();};refFile.onchange=()=>{const files=[...(refFile.files||[])];refFile.value="";uploadRefs(files,pendingRefSegmentIndex);};
    const assetDialog=$(root,"[data-asset-dialog]"),assetGrid=$(root,"[data-asset-grid]"),assetFilesInput=nativeFileInput("image/png,image/jpeg,image/webp",true,"data-asset-files");
    assetFilesInput.onchange=async()=>{await useAssetFiles(assetFilesInput.files||[]);assetFilesInput.value="";};
    $(root,"[data-ref-current]").onclick=()=>{assetDialog.hidden=true;};$(root,"[data-ref-library]").onclick=async()=>{assetTargetSegmentIndex=state.selected_segment;assetMode=true;assetDialog.hidden=false;try{await loadAssetLibrary();}catch(error){notify(`读取公共资产库失败：${error.message}`,true);}};
    $(root,"[data-asset-files-pick]").onclick=()=>assetFilesInput.click();
    $$(root,"[data-asset-category]").forEach(tab=>tab.onclick=()=>{assetCategory=tab.dataset.assetCategory;renderAssetLibrary();});
    $$(root,"[data-asset-close]").forEach(button=>button.onclick=()=>{assetDialog.hidden=true;});assetDialog.onclick=event=>{if(event.target===assetDialog)assetDialog.hidden=true;};
    $(root,"[data-asset-select-all]").onclick=()=>{assetFiles.filter(item=>assetCategory==="all"||(item.category||"other")===assetCategory).forEach(item=>item.selected=true);renderAssetLibrary();};
    $(root,"[data-asset-select-none]").onclick=()=>{assetFiles.filter(item=>assetCategory==="all"||(item.category||"other")===assetCategory).forEach(item=>item.selected=false);renderAssetLibrary();};
    $(root,"[data-asset-delete]").onclick=async()=>{const ids=assetFiles.filter(item=>item.selected).map(item=>item.id);if(!ids.length)return notify("请先选择要删除的资产",true);if(!window.confirm("从公共资产库删除选中图片？其他导演台的资产库也会同步删除，已经应用到分镜的参考图会保留。"))return;try{const data=await libraryPost("delete",{asset_ids:ids});await loadAssetLibrary();notify(`已删除 ${data.deleted||0} 个资产`);}catch(error){notify(error.message,true);}};
    $(root,"[data-asset-apply]").onclick=async()=>{const chosen=assetFiles.filter(item=>item.selected);if(!chosen.length)return notify("请先在资产库勾选图片",true);if(referenceImages(state,assetTargetSegmentIndex).length>=9)return notify("目标分镜已经有 9 张参考图",true);try{await save({throwOnError:true});const data=await libraryPost("apply",{asset_ids:chosen.map(item=>item.id),segment_index:assetTargetSegmentIndex,reference_scope:"segment"});state=data.project;assetFiles.forEach(item=>item.selected=false);assetDialog.hidden=true;syncWidgets();render();notify(`已把资产应用到分镜 ${assetTargetSegmentIndex+1}`);}catch(error){notify(error.message,true);}};
    const bindImageDrop=(element,handler)=>{element.ondragenter=event=>{if(!imageFiles(event.dataTransfer?.files).length&&![...(event.dataTransfer?.items||[])].some(item=>item.kind==="file"&&String(item.type||"").startsWith("image/")))return;event.preventDefault();element.classList.add("is-image-dragover");};element.ondragover=event=>{event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect="copy";element.classList.add("is-image-dragover");};element.ondragleave=event=>{if(!element.contains(event.relatedTarget))element.classList.remove("is-image-dragover");};element.ondrop=async event=>{event.preventDefault();element.classList.remove("is-image-dragover");await handler(imageFiles(event.dataTransfer?.files));};};
    bindImageDrop($(root,"[data-ref-drop]"),files=>uploadRefs(files,state.selected_segment));
    bindImageDrop(assetGrid,files=>useAssetFiles(files));
    $(root,"[data-copy]").onclick=()=>addSegment(state.selected_segment+1,selected());
    $(root,"[data-delete]").onclick=async()=>{if(state.segments.length<=1)return;state.segments.splice(state.selected_segment,1);state.selected_segment=Math.min(state.selected_segment,state.segments.length-1);normalizeSegments();await save();render();};
    $(root,"[data-clear]").onclick=async()=>{
        state.segments=[{id:newStudioId().replaceAll("-","").slice(0,12),name:"分镜 01",start:0,end:0,refs:[],original_prompt:"",optimized_prompt:""}];
        state.selected_segment=0;
        state.global_refs=[];state.settings.reference_global=false;
        state.audio=null;state.audio_tracks=[];state.audio_cuts=[];
        state.selected_audio_track=0;state.duration=0;state.sample_rate=0;
        ++audioSeekToken;audioSeeking=false;pinnedTime=0;selectedCutIndex=-1;
        await loadSelectedAudioTrack();
        waveWrap.scrollLeft=0;playheadLine.style.left="0%";hoverLine.style.display="none";
        $(root,"[data-player-time]").textContent=`${time(0)} / ${time(0)}`;
        $(root,"[data-seek]").value=0;
        await save();render();
    };
    $(root,"[data-prev]").onclick=()=>selectSegment(state.selected_segment-1);$(root,"[data-next]").onclick=()=>selectSegment(state.selected_segment+1);$(root,"[data-new-right]").onclick=()=>addSegmentFromAudio();
    const archiveMarks = () => ({
        nodes:(node.graph?._nodes||[]).filter(item=>item.properties?.xiantuDigitalHumanV3Tags?.[String(node.id)])
            .map(item=>({id:item.id,type:item.comfyClass||item.type,tag:structuredClone(item.properties.xiantuDigitalHumanV3Tags[String(node.id)])})),
        groups:structuredClone(node.graph?.extra?.xiantuDigitalHumanV3Groups?.[String(node.id)]||{}),
    });
    const restoreArchiveMarks = marks => {
        for(const entry of marks?.nodes||[]){
            const target=node.graph?.getNodeById(entry.id);
            if(!target||String(target.comfyClass||target.type)!==String(entry.type))continue;
            target.properties??={};target.properties.xiantuDigitalHumanV3Tags??={};
            target.properties.xiantuDigitalHumanV3Tags[String(node.id)]=structuredClone(entry.tag);
        }
        if(marks?.groups&&node.graph){node.graph.extra??={};node.graph.extra.xiantuDigitalHumanV3Groups??={};node.graph.extra.xiantuDigitalHumanV3Groups[String(node.id)]=structuredClone(marks.groups);}
        node.setDirtyCanvas?.(true,true);
    };
    $(root,"[data-import]").onclick=()=>{
        const input=nativeFileInput(".zip,.json,application/zip,application/json",false,"data-project-import");
        input.onchange=async()=>{
            const file=input.files?.[0];if(!file)return;
            try{
                await save({throwOnError:true});
                if(/\.zip$/i.test(file.name)){
                    const form=new FormData();form.append("file",file,file.name);
                    const data=await jsonFetch("/xiantu/dhv3/projects/import",{method:"POST",body:form});
                    audio.pause();decoded=null;pinnedTime=0;selectedCutIndex=-1;
                    state=data.project;normalizeAudioTracks();normalizeSegments();syncAssetFilesFromState();
                    restoreArchiveMarks(data.function_marks);syncWidgets();
                    await loadSelectedAudioTrack();render();syncRunSettings();notify(`已导入项目：${state.segments.length} 个分镜，参考图和音频已恢复`);
                }else{
                    const incoming=JSON.parse(await file.text()),segments=incoming.segments||incoming;
                    if(!Array.isArray(segments)||!segments.length)throw new Error("分镜文件格式错误");
                    state.segments=segments;state.selected_segment=0;normalizeSegments();await save();render();notify("已导入旧版分镜 JSON");
                }
            }catch(error){notify(`导入失败：${error.message}`,true);}
        };
        input.click();
    };
    $(root,"[data-export]").onclick=async()=>{
        const button=$(root,"[data-export]");button.disabled=true;
        try{
            await save({throwOnError:true});
            const response=await api.fetchApi(endpoint(state,"/export"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({function_marks:archiveMarks()})});
            if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||`请求失败 (${response.status})`);}
            const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");
            a.href=url;a.download="数字人V3项目.zip";a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
            notify(`已导出 ${state.segments.length} 个分镜、提示词、参考图及音频`);
        }catch(error){notify(`导出失败：${error.message}`,true);}finally{button.disabled=false;}
    };
    $$ (root,"[data-setting]").forEach(el=>el.onchange=async()=>{state.settings[el.dataset.setting]=el.value;calculate(false);await save();renderForm();});
    $(root,"[data-ref-size]").onchange=e=>{state.settings.reference_size=e.target.value;save();};$(root,"[data-fps]").onchange=e=>{state.settings.fps=Number(e.target.value);save();};
    $(root,"[data-filename-prefix]").oninput=event=>{state.settings.filename_prefix=event.target.value.slice(0,80);clearTimeout(root._saveFilenamePrefix);root._saveFilenamePrefix=setTimeout(save,350);};
    $$(root,"[data-prompt-tab]").forEach(tab=>tab.onclick=async()=>{promptView=tab.dataset.promptTab==="optimized"?"optimized":"original";if(promptView==="optimized"){try{const data=await jsonFetch(endpoint(state));state=data.project;state.results||=[];normalizeAudioTracks();normalizeSegments();syncWidgets();}catch{}}renderPrompt();$(root,"[data-original-count]").textContent=String(promptView==="optimized"?selected().optimized_prompt||"":selected().original_prompt||"").length;});
    promptEditor.oninput=event=>{const field=promptEditor.dataset.promptMode==="optimized"?"optimized_prompt":"original_prompt";selected()[field]=promptText();$(root,"[data-original-count]").textContent=selected()[field].length;rememberPromptRange();if(event.data==="@"||selected()[field].endsWith("@"))showMentionMenu();else $(root,"[data-mention-menu]").hidden=true;clearTimeout(root._saveText);root._saveText=setTimeout(()=>save({writeOptimizedPrompt:field==="optimized_prompt"}),350);};
    promptEditor.onkeyup=rememberPromptRange;promptEditor.onmouseup=rememberPromptRange;promptEditor.onfocus=rememberPromptRange;
    $(root,"[data-auto-optimize]").onchange=async event=>{state.settings.auto_optimize=event.target.checked;await save();notify(event.target.checked?"已开启自动优化：生成时由工作台内部调用本地 Qwen H3 Prompt":"已关闭自动优化：直接使用原始提示词生成条件");};
    $$(root,"[data-model-profile]").forEach(button=>button.onclick=async()=>{const profile=button.dataset.modelProfile;if(profile!=="h3")return;state.settings.model_profile=profile;await save();renderForm();notify("当前数字人模型：H3模型");});
    const optimizationDialog=$(root,"[data-opt-dialog]");
    $(root,"[data-opt-open]").onclick=async()=>{optimizationDialog.hidden=false;await loadQwenModels();};
    $(root,"[data-opt-model-refresh]").onclick=async()=>{qwenModelsLoaded=false;await loadQwenModels(true);};
    $$(root,"[data-opt-close]").forEach(button=>button.onclick=()=>{optimizationDialog.hidden=true;});
    optimizationDialog.onclick=event=>{if(event.target===optimizationDialog)optimizationDialog.hidden=true;};
    $$(root,"[data-opt-setting]").forEach(el=>el.onchange=async()=>{const key=el.dataset.optSetting;let value=el.type==="checkbox"?el.checked:el.value;if(el.type==="number")value=Number(value);state.settings[key]=value;await save();});
    $(root,"[data-clear-prompt]").onclick=()=>{promptEditor.replaceChildren();selected()[promptView==="optimized"?"optimized_prompt":"original_prompt"]="";save({writeOptimizedPrompt:promptView==="optimized"});renderForm();};
    generateButton.onclick=async()=>{
        if(generationActive){
            if(generationStopRequested)return;
            try{await stopGeneration();}catch(error){generationStopRequested=false;setGenerationState("running",generationPercent,`停止失败：${error.message}`);notify(`停止失败：${error.message}`,true);}
            return;
        }
        generationStopRequested=false;generationLog.length=0;
        normalizeSegments();const selectedIndices=state.segments.map((segment,index)=>segment.generate_selected!==false?index:-1).filter(index=>index>=0);
        if(!selectedIndices.length)return notify("请先勾选至少一个要生成的分镜",true);
        generationOwnerToken=newStudioId();node._dh3GenerationOwner=generationOwnerToken;
        generationOriginalId=selected()?.id;generationProjectId=state.id;
        generationPlan=selectedIndices.map(index=>{
            const shot=state.segments[index];
            return Object.freeze({index,id:shot.id,start:Number(shot.start),end:Number(shot.end)});
        });
        generationTotal=selectedIndices.length;generationCompleted=0;generationAdvancing=false;generationPromptId="";completedPromptIds.clear();setGenerationState("submitting",0,`准备严格按顺序生成 ${generationTotal} 个分镜 · 0%`);
        try{
            const removed=0;
            await submitGenerationAt(0);
            if(generationStopRequested)return;
            notify(removed?`已移除旧的外部 Qwen 回路线；当前只提交第 1 个，完成后再提交下一个`:`当前只提交第 1 个，完成后再提交下一个`);
        }catch(error){
            await restoreGenerationSelection().catch(()=>{});
            if(generationStopRequested){setGenerationState("idle",generationPercent,"已停止生成");if(node._dh3GenerationOwner===generationOwnerToken)node._dh3GenerationOwner="";}
            else{setGenerationState("error",generationPercent,`提交失败：${error.message}`);notify(`生成提交失败：${error.message}`,true);}
        }
    };
    $$(root,"[data-result-tab]").forEach(tab=>tab.onclick=()=>{resultView=tab.dataset.resultTab;previewResultId="";renderResults();});
    $(root,"[data-result-all]").onchange=event=>{state.results.filter(record=>resultKind(record)===resultView).forEach(record=>record.selected=event.target.checked);save();renderResults();};
    $(root,"[data-result-delete]").onclick=async()=>{
        const kind=resultView,keep=state.results.filter(record=>!record.selected||resultKind(record)!==kind);
        const count=state.results.length-keep.length;
        if(!count)return notify("请在当前页选择要删除的生成记录",true);
        state.results=keep;
        if(!keep.some(record=>record.id===previewResultId))previewResultId="";
        await save();renderResults();notify("已删除 "+count+" 条生成记录");
    };
    $(root,"[data-result-folder]").onclick=async()=>{try{await jsonFetch(endpoint(state,"/results/open-folder"),{method:"POST"});notify("已打开输出目录");}catch(error){notify(`打开输出目录失败：${error.message}`,true);}};
    $(root,"[data-result-merge]").onclick=async()=>{
        const mergeButton=$(root,"[data-result-merge]");
        if(mergeButton.disabled)return;
        const kind=resultView;
        if(kind==="merged")return notify("请选择放大前或放大后的视频合并",true);
        const ids=state.results.filter(record=>record.selected&&resultKind(record)===kind).map(record=>record.id);
        if(ids.length<2)return notify(`请在“${kind==="before"?"放大前":"放大后"}”中至少选择两个视频再合并`,true);
        const label=mergeButton.textContent;
        mergeButton.disabled=true;mergeButton.textContent="合并中…";
        try{
            notify("正在按分镜编号从小到大合并…");
            const data=await jsonFetch(endpoint(state,"/merge"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({result_ids:ids,result_kind:kind}),timeoutMs:null,skipStatusRetry:true});
            state=data.project;resultView="merged";previewResultId=data.result.id;renderResults();notify(`视频合并完成：${data.result.filename}`);
        }catch(error){notify(error.message,true);}
        finally{mergeButton.disabled=false;mergeButton.textContent=label;}
    };
    const updatePlayhead=()=>{
        pinnedTime=Number(audio.currentTime||0);$(root,"[data-player-time]").textContent=`${time(audio.currentTime)} / ${time(audio.duration||0)}`;$(root,"[data-seek]").value=audio.duration?audio.currentTime/audio.duration:0;positionWaveLine(playheadLine,pinnedTime);
        if(!audio.paused&&!audio.ended&&zoom>1)scrollWaveToTime(pinnedTime);
    };
    const animatePlayhead=()=>{updatePlayhead();if(!audio.paused&&!audio.ended)playFrame=requestAnimationFrame(animatePlayhead);};
    const seekAudio=(target,play=false)=>{const duration=Number(audio.duration||state?.duration||0),wanted=Math.max(0,Math.min(duration,Number(target)||0)),token=++audioSeekToken;pinnedTime=wanted;positionWaveLine(playheadLine,wanted);$(root,"[data-player-time]").textContent=`${time(wanted)} / ${time(duration)}`;$(root,"[data-seek]").value=duration?wanted/duration:0;const finish=()=>{if(token!==audioSeekToken)return;audioSeeking=false;pinnedTime=wanted;positionWaveLine(playheadLine,wanted);if(play)audio.play().catch(error=>notify(`音频播放失败：${error.message}`,true));};if(audio.readyState<=0||!Number.isFinite(audio.duration)){audio.addEventListener("loadedmetadata",()=>{if(token===audioSeekToken)seekAudio(wanted,play);},{once:true});audio.load();return;}audio.pause();const same=Math.abs(Number(audio.currentTime||0)-wanted)<.02;if(same){finish();return;}audioSeeking=true;audio.addEventListener("seeked",finish,{once:true});audio.currentTime=wanted;setTimeout(()=>{if(token===audioSeekToken&&audioSeeking)finish();},800);};
    $(root,"[data-play]").onclick=()=>{if(!audio.paused)return audio.pause();seekAudio(pinnedTime,true);};audio.onplay=()=>{$(root,"[data-play]").textContent="Ⅱ";cancelAnimationFrame(playFrame);playFrame=requestAnimationFrame(animatePlayhead);};audio.onpause=()=>{$(root,"[data-play]").textContent="▶";cancelAnimationFrame(playFrame);};audio.onended=audio.onpause;audio.ontimeupdate=()=>{if(!audio.seeking&&!audioSeeking)updatePlayhead();};$(root,"[data-seek]").oninput=e=>{const duration=Number(audio.duration||state?.duration||0);if(duration)seekAudio(Number(e.target.value)*duration,false);};$(root,"[data-volume]").oninput=e=>audio.volume=Number(e.target.value);
    const setZoom=value=>{const duration=state?.duration||1,center=(waveWrap.scrollLeft+waveWrap.clientWidth/2)/Math.max(1,waveStage.scrollWidth)*duration;zoom=Math.max(1,Math.min(8,Number(value)||1));$(root,"[data-zoom]").value=zoom;$(root,"[data-zoom-text]").textContent=`${zoom}×`;drawWave();cancelAnimationFrame(zoomFrame);zoomFrame=requestAnimationFrame(()=>{waveWrap.scrollLeft=Math.max(0,center/duration*waveStage.scrollWidth-waveWrap.clientWidth/2);});};
    waveWrap.onwheel=event=>{if(event.ctrlKey){event.preventDefault();setZoom(zoom+(event.deltaY<0?.5:-.5));return;}if(zoom>1&&(event.shiftKey||Math.abs(event.deltaY)>Math.abs(event.deltaX))){event.preventDefault();waveWrap.scrollLeft+=event.deltaX||event.deltaY;}};
    $(root,"[data-zoom]").oninput=e=>setZoom(e.target.value);$(root,"[data-marker]").onclick=()=>{showMarkers=!showMarkers;drawWave();};
    $(root,"[data-zoom-in-2]").onclick=()=>setZoom(zoom+.5);$(root,"[data-zoom-out-2]").onclick=()=>setZoom(zoom-.5);
    canvas.onmousemove=e=>{if(!state?.duration)return;const value=pointerTime(e);hoverLine.style.display="block";positionWaveLine(hoverLine,value);canvas.title=`${time(value)} · 单击后从这里播放`;};canvas.onmouseleave=()=>hoverLine.style.display="none";
    waveStage.addEventListener("pointerdown",event=>{
        if(event.button!==0||!state?.duration||event.target.closest?.(".dh3-cut-handle,.dh3-boundary-handle"))return;
        event.preventDefault();event.stopPropagation();audio.pause();cancelAnimationFrame(playFrame);audioSeeking=true;++audioSeekToken;
        waveStage.classList.add("is-scrubbing");waveStage.setPointerCapture?.(event.pointerId);
        const update=moveEvent=>{
            if(moveEvent.pointerId!==event.pointerId)return;
            pinnedTime=pointerTime(moveEvent);positionWaveLine(playheadLine,pinnedTime);
            $(root,"[data-player-time]").textContent=`${time(pinnedTime)} / ${time(audio.duration||state.duration||0)}`;
            $(root,"[data-seek]").value=state.duration?pinnedTime/state.duration:0;
        };
        const finish=upEvent=>{
            if(upEvent.pointerId!==event.pointerId)return;
            if(upEvent.type==="pointerup")update(upEvent);
            window.removeEventListener("pointermove",update);window.removeEventListener("pointerup",finish);window.removeEventListener("pointercancel",finish);
            waveStage.classList.remove("is-scrubbing");
            if(waveStage.hasPointerCapture?.(event.pointerId))waveStage.releasePointerCapture(event.pointerId);
            selectedCutIndex=(state.audio_cuts||[]).findIndex(c=>Math.abs(c-pinnedTime)<Math.max(.03,state.duration/waveStage.clientWidth*8));renderCutHandles();
            audioSeeking=false;seekAudio(pinnedTime,false);
        };
        update(event);window.addEventListener("pointermove",update);window.addEventListener("pointerup",finish);window.addEventListener("pointercancel",finish);
    },true);
    $(root,"[data-crop]").onclick=addCut;$(root,"[data-remove]").onclick=async()=>{if(selectedCutIndex<0)return notify("请先点击一个紫色切点",true);state.audio_cuts.splice(selectedCutIndex,1);selectedCutIndex=-1;await save();drawWave();notify("切点已删除");};$(root,"[data-deselect]").onclick=()=>{selectedCutIndex=-1;renderCutHandles();};
    new ResizeObserver(drawWave).observe(canvas);root.addEventListener("keydown",e=>{if(e.key==="Escape")closeStudio();});
    const directorTools=installDirectorTools({root,owner:node,getScene:selected,getState:()=>state,save,isBusy:()=>generationActive,notify,
        applyScene:async(originId,result)=>{
            const target=state?.segments?.find(segment=>String(segment.id)===originId);
            if(!target)return notify("原分镜已删除，未应用摄影设置",true);
            target.original_prompt=String(result.prompt||"");
            target.director_3d=structuredClone(result.settings||{});
            if(String(selected()?.id)===originId){promptView="original";renderForm();}
            await save();
            notify("已将摄影设置应用到原分镜提示词");
        },
    });
    init();return root;
}

app.registerExtension({
    name:"Xiantu.DigitalHumanV3",
    async nodeCreated(node){
        if(![NODE,MEDIA_NODE].includes(String(node.comfyClass||node.type)))return;
        const isMedia=String(node.comfyClass||node.type)===MEDIA_NODE;
        node.title="闲兔｜数字人工作台 V3";
        const repairPorts=()=>{
          if(isMedia)return;
          const legacyInputNames={clip:"H3_CLIP",vae:"H3_VIDEO_VAE",audio_vae:"H3_AUDIO_VAE"};
          for(const slot of node.inputs||[]){if(legacyInputNames[slot?.name])slot.name=legacyInputNames[slot.name];}
          const wantedInputs=[["H3_CLIP","CLIP"],["H3_VIDEO_VAE","VAE"],["H3_AUDIO_VAE","VAE"]];
          for(const [name,type] of wantedInputs){
            let slot=(node.inputs||[]).find(item=>item?.name===name);
            if(!slot){node.addInput?.(name,type);slot=(node.inputs||[]).find(item=>item?.name===name);}
            if(slot){slot.name=name;slot.type=type;slot.localized_name=name;}
          }
          const wantedOutputs=[["H3条件","CONDITIONING"],["H3 Latent","LATENT"],["H3图像","IMAGE"],["H3音频","AUDIO"],["H3放大前文件名","STRING"],["H3放大后文件名","STRING"]];
          for(let index=0;index<wantedOutputs.length;index++){
            const [name,type]=wantedOutputs[index];if(!node.outputs?.[index])node.addOutput?.(name,type);
            const slot=node.outputs?.[index];if(slot){slot.name=name;slot.type=type;slot.localized_name=name;}
          }
          // Do not remove ports after the H3 group. Future model adapters append
          // their own isolated input/output groups and must survive UI repair.
          const deprecatedOutputs=new Set(["时长","SKILL","原始提示词","文件名格式"]);
          for(let index=(node.outputs||[]).length-1;index>=wantedOutputs.length;index--){if(deprecatedOutputs.has(String(node.outputs[index]?.name||"")))node.removeOutput?.(index);}
          node.graph?.setDirtyCanvas?.(true,true);
        };
        repairPorts();setTimeout(repairPorts,0);setTimeout(repairPorts,120);setTimeout(repairPorts,500);
        for(const widget of node.widgets||[]){if(["project_id","segment_index","model_profile"].includes(widget.name)){widget.type="hidden";widget.computeSize=()=>[0,-4];widget.serialize=true;}}
        const open=()=>{if(node._dh3Studio?.isConnected){node._dh3Studio.hidden=false;return;}const previous=document.querySelector(".dh3-overlay");previous?._close?.();if(previous?.isConnected&&!previous.hidden)return;const panel=studio(node);node._dh3Studio=panel;document.body.appendChild(panel);};
        node.addWidget("button","打开数字人工作台",null,open,{serialize:false});
        requestAnimationFrame(()=>node.setSize?.([260,170]));
    }
});
