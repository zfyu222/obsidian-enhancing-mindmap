import MindMap from './mindmap/mindmap';
import { findPreset, effectiveNodeStyle, validPresetName, snapshotNodeStyle, LocalNodeStyle } from './nodeStyles';
import { renderPresetColorPicker, renderNodeBoxControls, renderTextPresetFields } from './StylePresetSettings';
import { editorSelection, applyEditorStyle, copyEditorStyle, selectEditorOffsets } from './mindmap/text-format';
import { formatTextPreset, pasteInlineTextStyle, readTextStyle } from './mindmap/text-presets';
import { styleClipboard } from './mindmap/style-clipboard';
import { t } from './lang/helpers';
import KeywordHighlighter from './mindmap/keyword-highlights';
import { LAYOUT_DIRECTIONS, LayoutDirection, layoutDirectionLabelKey, normalizeLayoutDirection } from './mindmap/layout-config';
import { THEME_PRESETS, BranchLineStyle, DEFAULT_THEME_ID } from './mindmap/theme-config';
import { MarkdownRenderer } from 'obsidian';
import { normalizeNodeNote } from './mindmap/node-note';

type TextSelection = {node: any; text: string; start: number; end: number};
type PresetSource =
    | {kind: 'node'; node: any; style: ReturnType<typeof snapshotNodeStyle>}
    | {kind: 'text'; selection: TextSelection; fields: ReturnType<typeof renderTextPresetFields>};

/** Per-map inspector. Text selection and node selection have separate formatting paths. */
export default class MindMapPanel {
    element: HTMLElement;
    private select: HTMLSelectElement;
    private status: HTMLElement;
    private heading: HTMLElement;
    private presetSection: HTMLElement;
    private presetHeading: HTMLElement;
    private nodeWidth: HTMLInputElement;
    private autoWidth: HTMLButtonElement;
    private codeWrap: HTMLInputElement;
    private widthControls: HTMLElement;
    private fontSize: HTMLInputElement;
    private sizeTimer?: ReturnType<typeof setTimeout>;
    private sizeDraft?: {nodes: any[]; editor?: any; text?: TextSelection; value: number | null};
    private reset: HTMLButtonElement;
    private color: ReturnType<typeof renderPresetColorPicker>;
    private box: ReturnType<typeof renderNodeBoxControls>;
    private buttons: Record<string,HTMLButtonElement> = {};
    private textSelection?: TextSelection;
    private pending = false;
    private savePreset: HTMLButtonElement;
    private copyStyleButton: HTMLButtonElement;
    private pasteStyleButton: HTMLButtonElement;
    private presetForm: HTMLFormElement;
    private presetName: HTMLInputElement;
    private presetError: HTMLElement;
    private presetSubmit: HTMLButtonElement;
    private presetCancel: HTMLButtonElement;
    private presetFields: HTMLElement;
    private presetSource?: PresetSource;
    private savingPreset = false;
    private doc: Document;
    private updateKeywords?: () => void;
    private layoutSelect!: HTMLSelectElement;
    private layoutStatus!: HTMLElement;
    private expandAllButton!: HTMLButtonElement;
    private collapseAllButton!: HTMLButtonElement;
    private levelButtons: HTMLButtonElement[] = [];
    private noteSection!: HTMLElement;
    private notePreview!: HTMLElement;
    private noteEditButton!: HTMLButtonElement;
    private noteDeleteButton!: HTMLButtonElement;
    private noteRenderKey = '';
    private noteRenderSeq = 0;
    private edgeToggle?: HTMLButtonElement;
    private autoOpened = false;
    private openedByClick = false;
    private userPinned = false;
    private activeTab: 'style' | 'canvas' = 'style';
    private styleTabBtn!: HTMLButtonElement;
    private canvasTabBtn!: HTMLButtonElement;
    private stylePane!: HTMLElement;
    private canvasPane!: HTMLElement;
    private hostEl: HTMLElement;
    private structureTrigger!: HTMLButtonElement;
    private structureThumb!: HTMLElement;
    private structureLabel!: HTMLElement;
    private themeTrigger!: HTMLButtonElement;
    private themeThumb!: HTMLElement;
    private themeLabel!: HTMLElement;
    private flyoutEl: HTMLElement | null = null;
    private activeFlyout: 'structure' | 'theme' | null = null;
    private sheetExpanded = false;
    private themeCards: HTMLButtonElement[] = [];
    private layoutTiles: HTMLButtonElement[] = [];
    private lineStyleButtons: Record<BranchLineStyle, HTMLButtonElement> = {} as any;
    private rainbowToggle!: HTMLInputElement;
    private levelDisRange!: HTMLInputElement;
    private levelDisValue!: HTMLElement;
    private nodeDisRange!: HTMLInputElement;
    private nodeDisValue!: HTMLElement;
    constructor(private map: MindMap, host: HTMLElement, manage: () => void, private mobile = false) {
        this.hostEl = host;
        this.doc = host.ownerDocument;
        this.element = document.createElement('aside'); this.element.className = 'mm-side-panel';
        this.element.setAttribute('aria-label', t('Mind map panel'));
        if (!mobile) {
            this.element.hidden = true;
            this.edgeToggle = this.doc.createElement('button');
            this.edgeToggle.type = 'button';
            this.edgeToggle.className = 'mm-panel-edge-toggle';
            this.edgeToggle.innerHTML = '<svg viewBox="0 0 10 14" width="8" height="12" aria-hidden="true"><path d="M2 1.5L8.5 7L2 12.5Z" fill="currentColor"/></svg>';
            this.edgeToggle.addEventListener('mousedown', event => event.preventDefault());
            this.edgeToggle.addEventListener('click', () => this.toggle());
            host.appendChild(this.edgeToggle);
        }
        host.appendChild(this.element);

        if (mobile) {
            this.element.classList.add('mm-mobile-panel'); this.element.hidden = true;
            this.attachMobileSheetHandle(this.element, () => { this.hide(); map.focusAfterHistory(); });
            map.appEl.addEventListener('click', this.canvasClick);
        }

        const header = this.doc.createElement('div');
        header.className = 'mm-drawer-header';
        const title = this.doc.createElement('h3');
        title.textContent = t('Format settings');
        const close = this.doc.createElement('button');
        close.type = 'button';
        close.className = 'mm-drawer-close';
        close.setAttribute('aria-label', t('Close mind map panel'));
        close.title = t('Close mind map panel');
        close.textContent = '×';
        close.addEventListener('click', () => { this.hide(); map.focusAfterHistory(); });
        header.append(title, close);
        this.element.appendChild(header);

        const tabs = this.doc.createElement('div');
        tabs.className = 'mm-segmented-tabs';
        this.styleTabBtn = this.makePanelTab(t('Tab style'), 'style');
        this.canvasTabBtn = this.makePanelTab(t('Tab canvas'), 'canvas');
        tabs.append(this.styleTabBtn, this.canvasTabBtn);
        this.element.appendChild(tabs);

        const body = this.doc.createElement('div');
        body.className = 'mm-drawer-body';
        this.stylePane = this.doc.createElement('div');
        this.stylePane.className = 'mm-panel-pane';
        this.canvasPane = this.doc.createElement('div');
        this.canvasPane.className = 'mm-panel-pane';
        this.canvasPane.hidden = true;
        body.append(this.stylePane, this.canvasPane);
        this.element.appendChild(body);

        this.layoutControls(this.canvasPane);
        this.themeControls(this.canvasPane);
        if (!map.highlights) map.highlights = new KeywordHighlighter(map);
        this.keywordControls(this.canvasPane);

        const section = document.createElement('section'); section.className = 'mm-panel-card'; this.stylePane.appendChild(section);
        this.heading = document.createElement('h4'); this.heading.className = 'mm-panel-style-heading'; section.appendChild(this.heading);
        this.status = document.createElement('p'); this.status.className = 'mm-panel-status'; section.appendChild(this.status);
        this.color = renderPresetColorPicker(section, undefined, () => this.apply('color', this.color.value), false);
        const sizeRow = document.createElement('div'); sizeRow.className = 'mm-panel-size'; section.appendChild(sizeRow);
        const sizeLabel = document.createElement('label'); sizeLabel.textContent = t('Font size'); sizeRow.appendChild(sizeLabel);
        this.fontSize = document.createElement('input'); this.fontSize.type = 'number'; this.fontSize.min = '8'; this.fontSize.max = '72';
        this.fontSize.placeholder = t('Default'); this.fontSize.setAttribute('aria-label', t('Font size')); sizeLabel.appendChild(this.fontSize);
        this.fontSize.step = 'any';
        this.fontSize.addEventListener('input', this.scheduleFontSize);
        const toggles = document.createElement('div'); toggles.className = 'mm-panel-format-buttons'; section.appendChild(toggles);
        for (const [key, label, text] of [['bold','Bold','B'],['italic','Italic','I'],['underline','Underline','U'],['strike','Strikethrough','S']]) {
            const button = document.createElement('button'); button.type = 'button'; button.textContent = text;
            button.setAttribute('aria-label', t(label as any)); button.title = t(label as any); button.dataset.format = key;
            button.addEventListener('mousedown', e => e.preventDefault()); button.addEventListener('click', () => this.apply(key));
            this.buttons[key] = button; toggles.appendChild(button);
        }
        this.box = renderNodeBoxControls(section, patch => {
            if (this.pending || this.textSelection || map.isComposing || !map.getSelectedNodes().length) return;
            this.cancelFontSize(); map.applyLocalNodeStyle(patch); this.update();
            if ('borderStyle' in patch || 'parentLineStyle' in patch || 'childLineStyle' in patch) map.focusAfterHistory();
        }, true);
        this.widthControls = document.createElement('div'); this.widthControls.className = 'mm-panel-width'; section.appendChild(this.widthControls);
        const widthLabel = document.createElement('label'); widthLabel.textContent = t('Node width'); this.widthControls.appendChild(widthLabel);
        this.nodeWidth = document.createElement('input'); this.nodeWidth.type = 'number'; this.nodeWidth.min = '80'; this.nodeWidth.max = '4000'; this.nodeWidth.step = '1';
        this.nodeWidth.setAttribute('aria-label', t('Node width')); this.nodeWidth.placeholder = t('Automatic width'); widthLabel.appendChild(this.nodeWidth);
        this.nodeWidth.addEventListener('change', () => {
            const value = this.nodeWidth.value === '' ? null : Number(this.nodeWidth.value);
            if (value === null || (Number.isInteger(value) && value >= 80 && value <= 4000)) map.applyLocalNodeStyle({width: value});
            else {
                const nodes = map.getSelectedNodes();
                const widths = nodes.map(node => effectiveNodeStyle(node, map.setting.nodeStylePresets || [], map.setting.defaultNodeStyle).width);
                this.nodeWidth.value = widths.length && widths.every(w => w === widths[0]) ? widths[0]?.toString() || '' : '';
            }
            this.update();
        });
        this.autoWidth = document.createElement('button'); this.autoWidth.type = 'button'; this.autoWidth.textContent = t('Automatic width');
        this.autoWidth.addEventListener('click', () => { map.applyLocalNodeStyle({width: null}); map.focusAfterHistory(); }); this.widthControls.appendChild(this.autoWidth);
        const wrapLabel = document.createElement('label'); wrapLabel.textContent = t('Wrap code lines');
        this.codeWrap = document.createElement('input'); this.codeWrap.type = 'checkbox'; this.codeWrap.setAttribute('aria-label', t('Wrap code lines'));
        this.codeWrap.addEventListener('change', () => map.applyLocalNodeStyle({codeWrap: this.codeWrap.checked})); wrapLabel.prepend(this.codeWrap); this.widthControls.appendChild(wrapLabel);
        this.reset = document.createElement('button'); this.reset.type = 'button'; this.reset.className = 'mm-panel-ghost-btn'; this.reset.textContent = t('Clear local node style');
        this.reset.addEventListener('click', () => { this.cancelFontSize(); map.applyLocalNodeStyle(); map.focusAfterHistory(); }); section.appendChild(this.reset);
        this.presetSection = document.createElement('section'); this.presetSection.className = 'mm-panel-card mm-panel-presets'; this.stylePane.appendChild(this.presetSection);
        this.presetHeading = document.createElement('h4'); this.presetSection.appendChild(this.presetHeading);
        const styleActions = document.createElement('div'); styleActions.className = 'mm-panel-style-actions';
        this.copyStyleButton = this.makeStyleAction('Copy style', () => this.copyStyle());
        this.pasteStyleButton = this.makeStyleAction('Paste style', () => this.pasteStyle());
        styleActions.append(this.copyStyleButton, this.pasteStyleButton);
        this.presetSection.appendChild(styleActions);
        this.select = document.createElement('select'); this.presetSection.appendChild(this.select);
        this.select.addEventListener('change', () => {
            if (this.pending || map.isComposing) return;
            this.cancelFontSize();
            if (this.textSelection) {
                const presets = map.view?.plugin?.settings.textStylePresets || [];
                const preset = findPreset(presets, this.select.value);
                this.select.value = '';
                if (preset) {
                    const saved = this.textSelection;
                    const result = formatTextPreset(saved.text, saved.start, saved.end, preset, presets);
                    if (result) this.applyTextStyle(saved, () => result);
                    else this.status.textContent = t('Select text outside formatting tags');
                }
                return;
            }
            if (this.select.value === '__mixed__') return;
            map.applyStylePreset(this.select.value || undefined); map.focusAfterHistory();
        });
        this.savePreset = document.createElement('button'); this.savePreset.type = 'button';
        this.savePreset.addEventListener('mousedown', event => event.preventDefault());
        this.savePreset.addEventListener('click', () => this.beginPreset());
        this.presetSection.appendChild(this.savePreset);
        this.presetForm = document.createElement('form'); this.presetForm.className = 'mm-panel-save-preset'; this.presetForm.hidden = true;
        const nameLabel = document.createElement('label'); nameLabel.textContent = t('Preset name'); this.presetForm.appendChild(nameLabel);
        this.presetName = document.createElement('input'); this.presetName.type = 'text'; this.presetName.maxLength = 80;
        this.presetName.setAttribute('aria-label', t('New preset name')); nameLabel.appendChild(this.presetName);
        this.presetFields = document.createElement('div'); this.presetForm.appendChild(this.presetFields);
        this.presetError = document.createElement('p'); this.presetError.className = 'mm-preset-error'; this.presetError.setAttribute('role','alert'); this.presetForm.appendChild(this.presetError);
        this.presetSubmit = document.createElement('button'); this.presetSubmit.type = 'submit'; this.presetSubmit.textContent = t('Save preset'); this.presetForm.appendChild(this.presetSubmit);
        this.presetCancel = document.createElement('button'); this.presetCancel.type = 'button'; this.presetCancel.textContent = t('Cancel saving preset');
        this.presetCancel.addEventListener('click', () => this.closePreset(true)); this.presetForm.appendChild(this.presetCancel);
        this.presetForm.addEventListener('submit', event => { event.preventDefault(); void this.createPreset(); });
        this.presetSection.appendChild(this.presetForm);
        const settings = document.createElement('button'); settings.type = 'button'; settings.className = 'mm-panel-ghost-btn'; settings.textContent = t('Manage style presets');
        settings.addEventListener('click', manage); this.presetSection.appendChild(settings);
        this.noteControls(this.stylePane);
        // Capture the range before a number input or native color picker takes focus.
        this.element.addEventListener('pointerdown', this.captureRange, true);
        this.doc.addEventListener('selectionchange', this.selectionChange);
        map.on('toolbarChange', this.update); map.on('mindMapChange', this.update); map.on('editStateChange', this.handleEditStateChange); map.on('nodeSelectClick', this.handleNodeSelectClick); map.on('canvasBlankClick', this.hide); map.on('iconPanelVisibilityChange', this.syncEdgeVisibility); map.on('splitOutlineVisibilityChange', this.syncEdgeVisibility); map.appEl.addEventListener('input', this.selectionChange);
        this.syncToggleVisual();
        this.update();
    }
    private makePanelTab(label: string, tab: 'style' | 'canvas'): HTMLButtonElement {
        const btn = this.doc.createElement('button');
        btn.type = 'button';
        btn.className = 'mm-segmented-tab' + (this.activeTab === tab ? ' is-active' : '');
        btn.textContent = label;
        btn.addEventListener('mousedown', e => e.preventDefault());
        btn.addEventListener('click', () => this.switchTab(tab));
        return btn;
    }
    private switchTab(tab: 'style' | 'canvas') {
        this.closeFlyout();
        this.activeTab = tab;
        this.styleTabBtn.classList.toggle('is-active', tab === 'style');
        this.canvasTabBtn.classList.toggle('is-active', tab === 'canvas');
        this.stylePane.hidden = tab !== 'style';
        this.canvasPane.hidden = tab !== 'canvas';
    }
    getActiveFlyout(): 'structure' | 'theme' | null {
        return this.activeFlyout;
    }
    private attachMobileSheetHandle(sheetEl: HTMLElement, onDismiss: () => void) {
        const handle = this.doc.createElement('button');
        handle.type = 'button';
        handle.className = 'mm-mobile-sheet-handle';
        handle.setAttribute('aria-label', t('Toggle mind map panel'));
        let dragStartY: number | null = null;
        let dragMoved = false;
        handle.addEventListener('touchstart', (e: TouchEvent) => {
            if (!e.touches || e.touches.length !== 1) return;
            dragStartY = e.touches[0].clientY;
            dragMoved = false;
        }, { passive: true });
        handle.addEventListener('touchmove', (e: TouchEvent) => {
            if (dragStartY === null || !e.touches || e.touches.length !== 1) return;
            const dy = e.touches[0].clientY - dragStartY;
            if (Math.abs(dy) >= 10) {
                dragMoved = true;
                e.preventDefault();
            }
        }, { passive: false });
        handle.addEventListener('touchend', (e: TouchEvent) => {
            if (dragStartY === null) return;
            const endY = e.changedTouches?.[0]?.clientY ?? dragStartY;
            const dy = endY - dragStartY;
            dragStartY = null;
            if (!dragMoved) return;
            const isExpanded = sheetEl.classList.contains('is-expanded');
            if (dy >= 64) {
                if (isExpanded) sheetEl.classList.remove('is-expanded');
                else onDismiss();
            } else if (dy <= -36) {
                sheetEl.classList.add('is-expanded');
            } else if (dy >= 30 && isExpanded) {
                sheetEl.classList.remove('is-expanded');
            }
        });
        handle.addEventListener('click', () => {
            if (dragMoved) { dragMoved = false; return; }
            sheetEl.classList.toggle('is-expanded');
        });
        sheetEl.appendChild(handle);
    }
    openCanvasFlyout(kind: 'structure' | 'theme') {
        if (this.mobile) {
            const alreadySame = this.activeFlyout === kind;
            if (alreadySame) {
                this.closeFlyout();
                return;
            }
            this.map.iconPanel?.hide?.();
            this.update();
            this.toggleFlyout(kind);
            return;
        }
        const alreadySame = !this.element.hidden && this.activeTab === 'canvas' && this.activeFlyout === kind;
        if (alreadySame) {
            this.closeFlyout();
            return;
        }
        this.map.iconPanel?.hide?.();
        if (this.element.hidden) {
            this.element.hidden = false;
            this.autoOpened = false;
            this.openedByClick = false;
            this.userPinned = true;
            this.syncToggleVisual();
        }
        this.switchTab('canvas');
        this.update();
        this.toggleFlyout(kind);
    }
    private structureSvg(direct: LayoutDirection): string {
        const map: Record<LayoutDirection, string> = {
            mindmap:
                '<path d="M44 36 C34 36 33 16 25 16 M44 36 C34 36 33 56 25 56 M76 36 C86 36 87 16 95 16 M76 36 C86 36 87 56 95 56" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>' +
                '<rect x="44" y="26" width="32" height="20" rx="3.5" fill="#64748b"/>' +
                '<rect x="8" y="10" width="18" height="11" rx="2.5" fill="#cbd5e1"/>' +
                '<rect x="8" y="51" width="18" height="11" rx="2.5" fill="#cbd5e1"/>' +
                '<rect x="94" y="10" width="18" height="11" rx="2.5" fill="#cbd5e1"/>' +
                '<rect x="94" y="51" width="18" height="11" rx="2.5" fill="#cbd5e1"/>',
            right:
                '<path d="M40 36 C50 36 51 14 60 14 M40 36 L60 36 M40 36 C50 36 51 58 60 58 M80 14 H90 M80 36 H90 M80 58 H90" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>' +
                '<rect x="10" y="26" width="30" height="20" rx="3.5" fill="#64748b"/>' +
                '<rect x="60" y="8" width="21" height="11" rx="2.5" fill="#94a3b8"/>' +
                '<rect x="60" y="30.5" width="21" height="11" rx="2.5" fill="#94a3b8"/>' +
                '<rect x="60" y="53" width="21" height="11" rx="2.5" fill="#94a3b8"/>' +
                '<rect x="90" y="9" width="20" height="9" rx="2" fill="#cbd5e1"/>' +
                '<rect x="90" y="31.5" width="20" height="9" rx="2" fill="#cbd5e1"/>' +
                '<rect x="90" y="54" width="20" height="9" rx="2" fill="#cbd5e1"/>',
            left:
                '<path d="M80 36 C70 36 69 14 60 14 M80 36 L60 36 M80 36 C70 36 69 58 60 58 M40 14 H30 M40 36 H30 M40 58 H30" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>' +
                '<rect x="80" y="26" width="30" height="20" rx="3.5" fill="#64748b"/>' +
                '<rect x="39" y="8" width="21" height="11" rx="2.5" fill="#94a3b8"/>' +
                '<rect x="39" y="30.5" width="21" height="11" rx="2.5" fill="#94a3b8"/>' +
                '<rect x="39" y="53" width="21" height="11" rx="2.5" fill="#94a3b8"/>' +
                '<rect x="10" y="9" width="20" height="9" rx="2" fill="#cbd5e1"/>' +
                '<rect x="10" y="31.5" width="20" height="9" rx="2" fill="#cbd5e1"/>' +
                '<rect x="10" y="54" width="20" height="9" rx="2" fill="#cbd5e1"/>',
            clockwise:
                '<path d="M60 12 A24 24 0 1 1 36 36" fill="none" stroke="#94a3b8" stroke-width="2" stroke-dasharray="4 3" stroke-linecap="round"/>' +
                '<path d="M31 32 L36 38 L42 32" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
                '<rect x="45" y="27" width="30" height="18" rx="3.5" fill="#64748b"/>' +
                '<rect x="86" y="13" width="22" height="10" rx="2.5" fill="#cbd5e1"/>' +
                '<rect x="86" y="49" width="22" height="10" rx="2.5" fill="#cbd5e1"/>' +
                '<rect x="12" y="49" width="22" height="10" rx="2.5" fill="#cbd5e1"/>',
            down:
                '<path d="M60 22 V31 M28 31 H92 M28 31 V38 M60 31 V38 M92 31 V38 M28 49 V55 M92 49 V55" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>' +
                '<rect x="44" y="8" width="32" height="14" rx="3" fill="#64748b"/>' +
                '<rect x="15" y="38" width="26" height="11" rx="2.5" fill="#94a3b8"/>' +
                '<rect x="47" y="38" width="26" height="11" rx="2.5" fill="#94a3b8"/>' +
                '<rect x="79" y="38" width="26" height="11" rx="2.5" fill="#94a3b8"/>' +
                '<rect x="17" y="55" width="22" height="9" rx="2" fill="#cbd5e1"/>' +
                '<rect x="81" y="55" width="22" height="9" rx="2" fill="#cbd5e1"/>',
            timeline:
                '<path d="M32 36 H110 M52 36 V22 M76 36 V50 M98 36 V22" fill="none" stroke="#94a3b8" stroke-width="2.2" stroke-linecap="round"/>' +
                '<circle cx="52" cy="36" r="3.5" fill="#64748b"/><circle cx="76" cy="36" r="3.5" fill="#64748b"/><circle cx="98" cy="36" r="3.5" fill="#64748b"/>' +
                '<rect x="8" y="27" width="26" height="18" rx="3" fill="#64748b"/>' +
                '<rect x="39" y="10" width="26" height="11" rx="2.5" fill="#cbd5e1"/>' +
                '<rect x="63" y="51" width="26" height="11" rx="2.5" fill="#cbd5e1"/>' +
                '<rect x="85" y="10" width="25" height="11" rx="2.5" fill="#cbd5e1"/>',
            fishbone:
                '<path d="M12 36 H86 M86 36 L108 24 V48 Z" fill="#64748b" stroke="#64748b" stroke-width="2" stroke-linejoin="round"/>' +
                '<path d="M36 36 L22 15 M62 36 L48 15 M44 36 L30 57 M70 36 L56 57" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>' +
                '<rect x="10" y="9" width="22" height="9" rx="2" fill="#cbd5e1"/>' +
                '<rect x="38" y="9" width="22" height="9" rx="2" fill="#cbd5e1"/>' +
                '<rect x="16" y="55" width="22" height="9" rx="2" fill="#cbd5e1"/>' +
                '<rect x="44" y="55" width="22" height="9" rx="2" fill="#cbd5e1"/>'
        };
        return `<svg viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">${map[direct]}</svg>`;
    }
    private themeSvg(presetId: string): string {
        const def = THEME_PRESETS.find(d => d.id === presetId) || THEME_PRESETS[0];
        const c1 = def.palette[0];
        const c2 = def.palette[1] || c1;
        const c3 = def.palette[2] || c1;
        const isDark = !!def.isDark;
        const subText = isDark ? 'rgba(255,255,255,0.62)' : 'rgba(15,23,42,0.32)';
        const leafBar = isDark ? 'rgba(255,255,255,0.38)' : 'rgba(15,23,42,0.22)';
        return (
            `<span class="mm-theme-preview" style="background:${def.previewBg}">` +
            `<svg viewBox="0 0 120 72" width="120" height="72" aria-hidden="true">` +
            `<path d="M44 36 C55 36 55 17 65 17 M44 36 L65 36 M44 36 C55 36 55 55 65 55" fill="none" stroke="${c1}" stroke-width="2" stroke-linecap="round"/>` +
            `<path d="M44 36 C55 36 55 36 65 36" fill="none" stroke="${c2}" stroke-width="2" stroke-linecap="round"/>` +
            `<path d="M44 36 C55 36 55 55 65 55" fill="none" stroke="${c3}" stroke-width="2" stroke-linecap="round"/>` +
            `<path d="M89 17 H97 M89 36 H97 M89 55 H97" fill="none" stroke="${subText}" stroke-width="1.4" stroke-linecap="round"/>` +
            `<rect x="10" y="26" width="34" height="20" rx="5" fill="${def.previewRoot}"/>` +
            `<rect x="17" y="34.5" width="20" height="3.2" rx="1.6" fill="#ffffff" opacity="0.92"/>` +
            `<rect x="65" y="11" width="24" height="12" rx="3.5" fill="${c1}" opacity="0.9"/>` +
            `<rect x="65" y="30" width="24" height="12" rx="3.5" fill="${c2}" opacity="0.9"/>` +
            `<rect x="65" y="49" width="24" height="12" rx="3.5" fill="${c3}" opacity="0.9"/>` +
            `<rect x="97" y="15" width="14" height="4" rx="2" fill="${leafBar}"/>` +
            `<rect x="97" y="34" width="14" height="4" rx="2" fill="${leafBar}"/>` +
            `<rect x="97" y="53" width="14" height="4" rx="2" fill="${leafBar}"/>` +
            `</svg></span>`
        );
    }
    private toggleFlyout(kind: 'structure' | 'theme') {
        if (this.activeFlyout === kind) {
            this.closeFlyout();
            return;
        }
        this.closeFlyout();
        const flyout = this.doc.createElement('div');
        flyout.className = `mm-canvas-flyout mm-canvas-flyout-${kind}${this.mobile ? ' mm-mobile-flyout' : ''}`;
        flyout.setAttribute('role', 'dialog');
        flyout.addEventListener('mousedown', e => e.stopPropagation());
        flyout.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });

        let contentHost: HTMLElement = flyout;
        if (this.mobile) {
            this.attachMobileSheetHandle(flyout, () => this.closeFlyout());
            const header = this.doc.createElement('div');
            header.className = 'mm-drawer-header mm-mobile-flyout-header';
            const title = this.doc.createElement('h3');
            title.textContent = t(kind === 'structure' ? 'Structure' : 'Theme');
            const actions = this.doc.createElement('div');
            actions.className = 'mm-mobile-flyout-actions';
            const moreBtn = this.doc.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'mm-mobile-flyout-more';
            moreBtn.textContent = t('Format settings');
            moreBtn.addEventListener('click', () => {
                this.closeFlyout();
                this.map.iconPanel?.hide?.();
                this.switchTab('canvas');
                this.element.hidden = false;
                this.userPinned = true;
                this.syncToggleVisual();
                this.update();
            });
            const closeBtn = this.doc.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'mm-drawer-close';
            closeBtn.setAttribute('aria-label', t('Close mind map panel'));
            closeBtn.textContent = '×';
            closeBtn.addEventListener('click', () => this.closeFlyout());
            actions.append(moreBtn, closeBtn);
            header.append(title, actions);
            flyout.appendChild(header);
            const scrollBody = this.doc.createElement('div');
            scrollBody.className = 'mm-flyout-body';
            flyout.appendChild(scrollBody);
            contentHost = scrollBody;
        }

        if (kind === 'structure') {
            const groups: Array<{ titleKey: string; items: LayoutDirection[] }> = [
                { titleKey: 'Basic logic', items: ['mindmap', 'right', 'left', 'clockwise'] },
                { titleKey: 'Organization', items: ['down'] },
                { titleKey: 'Timeline', items: ['timeline'] },
                { titleKey: 'Fishbone', items: ['fishbone'] }
            ];
            const defaultDirect = normalizeLayoutDirection(this.map.setting?.layoutDirect);
            const effectiveDirect = this.map.pageLayoutDirect || defaultDirect;
            this.layoutTiles = [];
            for (const group of groups) {
                const sec = this.doc.createElement('div');
                sec.className = 'mm-flyout-section';
                const heading = this.doc.createElement('div');
                heading.className = 'mm-flyout-section-title';
                heading.textContent = t(group.titleKey as any);
                const grid = this.doc.createElement('div');
                grid.className = 'mm-flyout-grid';
                for (const direct of group.items) {
                    const tile = this.doc.createElement('button');
                    tile.type = 'button';
                    tile.className = 'mm-flyout-card' + (direct === effectiveDirect ? ' is-active' : '');
                    tile.dataset.direct = direct;
                    tile.innerHTML = `<span class="mm-flyout-thumb">${this.structureSvg(direct)}</span><span class="mm-flyout-name">${t(layoutDirectionLabelKey(direct))}</span>`;
                    tile.addEventListener('click', () => {
                        if (this.pending || this.map.isComposing || this.map.layoutPreserved) return;
                        this.cancelFontSize();
                        this.map.setLayoutDirect(direct);
                        this.map.focusAfterHistory();
                        this.update();
                        if (!this.mobile) this.closeFlyout();
                    });
                    this.layoutTiles.push(tile);
                    grid.appendChild(tile);
                }
                sec.append(heading, grid);
                contentHost.appendChild(sec);
            }
        } else {
            const groups: Array<{ titleKey: string; ids: string[] }> = [
                { titleKey: 'Soft & Default', ids: ['morandi', 'sage-mist', 'sakura-blush', 'ocean-breeze', 'default'] },
                { titleKey: 'Business & Fresh', ids: ['business-blue', 'fresh-green', 'warm-amber', 'violet-dusk'] },
                { titleKey: 'Dark & Minimal', ids: ['minimal-mono', 'rose-gold', 'obsidian-gold', 'dark-neon'] }
            ];
            const activeTheme = this.map.pageTheme?.preset || DEFAULT_THEME_ID;
            this.themeCards = [];
            for (const group of groups) {
                const sec = this.doc.createElement('div');
                sec.className = 'mm-flyout-section';
                const heading = this.doc.createElement('div');
                heading.className = 'mm-flyout-section-title';
                heading.textContent = t(group.titleKey as any);
                const grid = this.doc.createElement('div');
                grid.className = 'mm-flyout-grid';
                for (const id of group.ids) {
                    const def = THEME_PRESETS.find(d => d.id === id);
                    if (!def) continue;
                    const card = this.doc.createElement('button');
                    card.type = 'button';
                    card.className = 'mm-flyout-card' + (def.id === activeTheme ? ' is-active' : '');
                    card.dataset.themeId = def.id;
                    card.innerHTML = `<span class="mm-flyout-thumb">${this.themeSvg(def.id)}</span><span class="mm-flyout-name">${t(def.labelKey as any)}</span>`;
                    card.addEventListener('click', () => {
                        if (this.pending || this.map.isComposing || this.map.themePreserved) return;
                        this.map.setPageTheme?.({ preset: def.id === DEFAULT_THEME_ID ? undefined : def.id });
                        this.update();
                        if (!this.mobile) this.closeFlyout();
                    });
                    this.themeCards.push(card);
                    grid.appendChild(card);
                }
                sec.append(heading, grid);
                contentHost.appendChild(sec);
            }
        }

        this.hostEl.appendChild(flyout);
        if (!this.mobile) {
            // Align flyout vertically to the clicked trigger (Structure aligns to Structure, Theme aligns to Theme)
            const triggerEl = kind === 'structure' ? this.structureTrigger : this.themeTrigger;
            const hostRect = this.hostEl.getBoundingClientRect?.();
            const trigRect = triggerEl?.getBoundingClientRect?.();
            if (hostRect && trigRect && hostRect.height > 0 && trigRect.height > 0) {
                const desiredTop = trigRect.top - hostRect.top - 12;
                const flyoutH = flyout.offsetHeight || 360;
                const maxTop = Math.max(8, hostRect.height - flyoutH - 12);
                const clampedTop = Math.max(8, Math.min(desiredTop, maxTop));
                flyout.style.top = `${Math.round(clampedTop)}px`;
            }
        }
        this.flyoutEl = flyout;
        this.activeFlyout = kind;
        this.structureTrigger?.classList.toggle('is-open', kind === 'structure');
        this.themeTrigger?.classList.toggle('is-open', kind === 'theme');
        this.doc.addEventListener('pointerdown', this.onFlyoutOutsideDown, true);
        this.doc.addEventListener('keydown', this.onFlyoutKeyDown, true);
        this.map.emit?.('panelVisibilityChange', true);
    }
    private onFlyoutOutsideDown = (e: Event) => {
        const target = e.target as Node | null;
        if (!target) return;
        const el = (typeof (target as any)?.closest === 'function' ? target : (target as any)?.parentElement) as Element | null;
        if (this.flyoutEl?.contains(target) || this.structureTrigger?.contains(target) || this.themeTrigger?.contains(target)) return;
        if (el?.closest?.('button[data-action="structure"], button[data-action="theme"]')) return;
        this.closeFlyout();
    };
    private onFlyoutKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            this.closeFlyout();
        }
    };
    closeFlyout() {
        const hadFlyout = !!this.flyoutEl || !!this.activeFlyout;
        this.doc.removeEventListener('pointerdown', this.onFlyoutOutsideDown, true);
        this.doc.removeEventListener('keydown', this.onFlyoutKeyDown, true);
        this.flyoutEl?.remove();
        this.flyoutEl = null;
        this.activeFlyout = null;
        this.structureTrigger?.classList.remove('is-open');
        this.themeTrigger?.classList.remove('is-open');
        if (hadFlyout) this.map.emit?.('panelVisibilityChange', !this.element.hidden);
    }
    private themeControls(parent: HTMLElement) {
        const section = this.doc.createElement('section');
        section.className = 'mm-panel-card mm-panel-theme';
        const heading = this.doc.createElement('h4');
        heading.textContent = t('Theme');
        section.appendChild(heading);

        this.themeTrigger = this.doc.createElement('button');
        this.themeTrigger.type = 'button';
        this.themeTrigger.className = 'mm-picker-trigger';
        this.themeThumb = this.doc.createElement('span');
        this.themeThumb.className = 'mm-picker-thumb';
        this.themeLabel = this.doc.createElement('span');
        this.themeLabel.className = 'mm-picker-label';
        const caret = this.doc.createElement('span');
        caret.className = 'mm-picker-caret';
        caret.textContent = '▾';
        this.themeTrigger.append(this.themeThumb, this.themeLabel, caret);
        this.themeTrigger.addEventListener('mousedown', e => e.preventDefault());
        this.themeTrigger.addEventListener('click', () => {
            if (this.pending || this.map.isComposing || this.map.themePreserved) return;
            this.toggleFlyout('theme');
        });
        section.appendChild(this.themeTrigger);

        const lineRow = this.doc.createElement('div');
        lineRow.className = 'mm-panel-inline-group';
        const lineLabel = this.doc.createElement('span');
        lineLabel.className = 'mm-panel-field-label';
        lineLabel.textContent = t('Line style');
        const seg = this.doc.createElement('div');
        seg.className = 'mm-mini-seg';
        for (const [style, key] of [['curve', 'Line curve'], ['polyline', 'Line polyline'], ['straight', 'Line straight']] as const) {
            const btn = this.doc.createElement('button');
            btn.type = 'button';
            btn.textContent = t(key as any);
            btn.addEventListener('mousedown', e => e.preventDefault());
            btn.addEventListener('click', () => {
                if (this.pending || this.map.isComposing) return;
                this.map.setPageTheme?.({ lineStyle: style });
                this.update();
            });
            this.lineStyleButtons[style] = btn;
            seg.appendChild(btn);
        }
        lineRow.append(lineLabel, seg);
        section.appendChild(lineRow);

        const rainbowRow = this.doc.createElement('label');
        rainbowRow.className = 'mm-panel-switch-row';
        const rainbowText = this.doc.createElement('span');
        rainbowText.textContent = t('Rainbow branches');
        this.rainbowToggle = this.doc.createElement('input');
        this.rainbowToggle.type = 'checkbox';
        this.rainbowToggle.className = 'mm-switch-input';
        this.rainbowToggle.addEventListener('change', () => {
            if (this.pending || this.map.isComposing) return;
            this.map.setPageTheme?.({ rainbow: this.rainbowToggle.checked });
            this.update();
        });
        rainbowRow.append(rainbowText, this.rainbowToggle);
        section.appendChild(rainbowRow);

        const makeSlider = (labelKey: string, min: number, max: number, defVal: number, prop: 'levelDis' | 'nodeDis') => {
            const row = this.doc.createElement('div');
            row.className = 'mm-panel-slider-block';
            const top = this.doc.createElement('div');
            top.className = 'mm-panel-slider-top';
            const lbl = this.doc.createElement('span');
            lbl.textContent = t(labelKey as any);
            const val = this.doc.createElement('span');
            val.className = 'mm-panel-slider-val';
            val.textContent = `${defVal}px`;
            top.append(lbl, val);
            const range = this.doc.createElement('input');
            range.type = 'range';
            range.min = String(min);
            range.max = String(max);
            range.value = String(defVal);
            range.addEventListener('input', () => { val.textContent = `${range.value}px`; });
            range.addEventListener('change', () => {
                if (this.pending || this.map.isComposing) return;
                val.textContent = `${range.value}px`;
                this.map.setPageTheme?.({ [prop]: Number(range.value) });
                this.update();
            });
            row.append(top, range);
            section.appendChild(row);
            return { range, val };
        };
        const hSlider = makeSlider('Horizontal spacing', 24, 96, 40, 'levelDis');
        const vSlider = makeSlider('Vertical spacing', 4, 40, 8, 'nodeDis');
        this.levelDisRange = hSlider.range;
        this.levelDisValue = hSlider.val;
        this.nodeDisRange = vSlider.range;
        this.nodeDisValue = vSlider.val;
        parent.appendChild(section);
    }
    private makeStyleAction(label: 'Copy style' | 'Paste style', run: () => void) {
        const button = this.doc.createElement('button'); button.type = 'button'; button.textContent = t(label);
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', run);
        return button;
    }
    private copyStyle() {
        if (this.pending || this.map.isComposing) return;
        const saved = this.textSelection;
        const nodes = this.map.getSelectedNodes();
        const copied = saved ? copyEditorStyle(this.map, saved.node, saved) :
            nodes.length === 1 && this.map.copyNodeStyle(nodes[0]);
        if (copied) this.status.textContent = t('Style copied');
    }
    private pasteStyle() {
        if (this.pending || this.map.isComposing) return;
        this.cancelFontSize();
        const saved = this.textSelection;
        if (saved) {
            const style = styleClipboard.text;
            if (!style) return;
            const result = pasteInlineTextStyle(saved.text, saved.start, saved.end, style);
            if (result) this.applyTextStyle(saved, () => result);
            else this.status.textContent = t('Select text outside formatting tags');
        } else if (styleClipboard.node) {
            this.map.pasteNodeStyle(this.map.getSelectedNodes());
            this.map.focusAfterHistory();
        }
    }
    private noteControls(parent: HTMLElement = this.stylePane) {
        const section = this.doc.createElement('section');
        section.className = 'mm-panel-card mm-panel-note';
        const heading = this.doc.createElement('h4');
        heading.textContent = t('Node note');
        const preview = this.doc.createElement('div');
        preview.className = 'mm-panel-note-preview markdown-rendered';
        preview.addEventListener('click', (evt: MouseEvent) => {
            const link = (evt.target as HTMLElement)?.closest?.('a.internal-link') as HTMLAnchorElement | null;
            if (!link) return;
            evt.preventDefault();
            evt.stopPropagation();
            const href = link.getAttribute('data-href') || link.getAttribute('href');
            if (href && this.map.view?.app?.workspace?.openLinkText) {
                this.map.view.app.workspace.openLinkText(
                    href,
                    this.map.view?.file?.path || this.map.path || '',
                    evt.ctrlKey || evt.metaKey
                );
            }
        });
        const actions = this.doc.createElement('div');
        actions.className = 'mm-panel-note-actions';
        const editBtn = this.doc.createElement('button');
        editBtn.type = 'button';
        editBtn.addEventListener('mousedown', e => e.preventDefault());
        editBtn.addEventListener('click', () => {
            const nodes = this.map.getSelectedNodes();
            if (nodes.length !== 1) return;
            this.map.openNodeNote?.(nodes[0], 'edit');
        });
        const deleteBtn = this.doc.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.addEventListener('mousedown', e => e.preventDefault());
        deleteBtn.addEventListener('click', () => {
            const nodes = this.map.getSelectedNodes();
            if (nodes.length === 1) this.map.deleteNodeNote?.(nodes[0]);
        });
        actions.append(editBtn, deleteBtn);
        section.append(heading, preview, actions);
        parent.appendChild(section);
        this.noteSection = section;
        this.notePreview = preview;
        this.noteEditButton = editBtn;
        this.noteDeleteButton = deleteBtn;
    }

    private layoutControls(parent: HTMLElement = this.canvasPane) {
        const section = this.doc.createElement('section'); section.className = 'mm-panel-card mm-panel-layout';
        const heading = this.doc.createElement('h4'); heading.textContent = t('Visual structure'); section.appendChild(heading);

        this.structureTrigger = this.doc.createElement('button');
        this.structureTrigger.type = 'button';
        this.structureTrigger.className = 'mm-picker-trigger';
        this.structureThumb = this.doc.createElement('span');
        this.structureThumb.className = 'mm-picker-thumb';
        this.structureLabel = this.doc.createElement('span');
        this.structureLabel.className = 'mm-picker-label';
        const caret = this.doc.createElement('span');
        caret.className = 'mm-picker-caret';
        caret.textContent = '▾';
        this.structureTrigger.append(this.structureThumb, this.structureLabel, caret);
        this.structureTrigger.addEventListener('mousedown', e => e.preventDefault());
        this.structureTrigger.addEventListener('click', () => {
            if (this.pending || this.map.isComposing || this.map.layoutPreserved) return;
            this.toggleFlyout('structure');
        });
        section.appendChild(this.structureTrigger);

        this.layoutSelect = this.doc.createElement('select');
        this.layoutSelect.className = 'mm-sr-only';
        this.layoutSelect.setAttribute('aria-label', t('Mind map layout direct'));
        this.layoutSelect.addEventListener('change', () => {
            if (this.pending || this.map.isComposing) return;
            this.cancelFontSize();
            const value = this.layoutSelect.value as LayoutDirection | '';
            this.map.setLayoutDirect(value || undefined);
            this.map.focusAfterHistory();
            this.update();
        });
        section.appendChild(this.layoutSelect);
        this.layoutStatus = this.doc.createElement('p'); this.layoutStatus.className = 'mm-panel-status'; this.layoutStatus.hidden = true;
        section.appendChild(this.layoutStatus);
        const actions = this.doc.createElement('div'); actions.className = 'mm-panel-layout-actions';
        this.expandAllButton = this.makeLayoutAction('Expand all node', () => {
            if (this.pending || this.map.isComposing) return;
            this.cancelFontSize(); this.map.expandAllNodes(); this.map.focusAfterHistory(); this.update();
        });
        this.collapseAllButton = this.makeLayoutAction('Collapse all node', () => {
            if (this.pending || this.map.isComposing) return;
            this.cancelFontSize(); this.map.collapseAllNodes(); this.map.focusAfterHistory(); this.update();
        });
        actions.append(this.expandAllButton, this.collapseAllButton);
        section.appendChild(actions);
        const levelRow = this.doc.createElement('div');
        levelRow.className = 'mm-panel-level-row';
        const levelLabel = this.doc.createElement('span');
        levelLabel.className = 'mm-panel-level-label';
        levelLabel.textContent = t('Expand to level');
        levelRow.appendChild(levelLabel);
        this.levelButtons = [1, 2, 3, 4].map(level => {
            const btn = this.doc.createElement('button');
            btn.type = 'button';
            btn.textContent = `${level}${t('Level')}`;
            btn.title = `${t('Expand to level')} ${level} (Alt+${level})`;
            btn.dataset.level = String(level);
            btn.addEventListener('mousedown', e => e.preventDefault());
            btn.addEventListener('click', () => {
                if (this.pending || this.map.isComposing) return;
                this.cancelFontSize();
                this.map.expandToLevel?.(level);
                this.map.focusAfterHistory();
                this.update();
            });
            levelRow.appendChild(btn);
            return btn;
        });
        section.appendChild(levelRow);
        parent.appendChild(section);
    }
    private makeLayoutAction(label: 'Expand all node' | 'Collapse all node', run: () => void) {
        const button = this.doc.createElement('button'); button.type = 'button'; button.textContent = t(label);
        button.addEventListener('mousedown', event => event.preventDefault());
        button.addEventListener('click', run);
        return button;
    }
    private keywordControls(parent: HTMLElement = this.canvasPane) {
        const highlights = this.map.highlights!;
        const section = this.doc.createElement('section'); section.className = 'mm-panel-card mm-panel-keywords';
        const heading = this.doc.createElement('h4'); heading.textContent = t('Highlight keywords'); section.appendChild(heading);
        const form = this.doc.createElement('form'); form.className = 'mm-keyword-form';
        const input = this.doc.createElement('input'); input.type = 'text'; input.maxLength = 200;
        input.placeholder = t('Enter keyword'); input.setAttribute('aria-label', t('Highlight keyword'));
        const add = this.doc.createElement('button'); add.type = 'submit'; add.textContent = t('Add keyword');
        form.appendChild(input); form.appendChild(add); section.appendChild(form);
        const label = this.doc.createElement('label'); label.className = 'mm-keyword-whole-word';
        const wholeWord = this.doc.createElement('input'); wholeWord.type = 'checkbox'; wholeWord.checked = highlights.wholeWord;
        label.appendChild(wholeWord); label.appendChild(this.doc.createTextNode(t('Whole word match'))); section.appendChild(label);
        const list = this.doc.createElement('div'); list.className = 'mm-keyword-list'; section.appendChild(list);
        const render = () => {
            list.textContent = '';
            highlights.keywords.forEach(keyword => {
                const chip = this.doc.createElement('span'); chip.className = 'mm-keyword-chip';
                chip.appendChild(this.doc.createTextNode(keyword));
                const color = this.doc.createElement('input'); color.type = 'color'; color.value = highlights.color(keyword);
                color.setAttribute('aria-label', t('Keyword color') + ': ' + keyword);
                color.addEventListener('change', () => highlights.setColor(keyword, color.value)); chip.prepend(color);
                const remove = this.doc.createElement('button'); remove.type = 'button'; remove.textContent = '×';
                remove.setAttribute('aria-label', t('Remove keyword') + ': ' + keyword);
                remove.addEventListener('click', () => { highlights.set(highlights.keywords.filter(value => value !== keyword)); render(); });
                chip.appendChild(remove); list.appendChild(chip);
            });
        };
        this.updateKeywords = render; this.map.on('keywordHighlightsChange', render);
        form.addEventListener('submit', event => {
            event.preventDefault(); if (!input.value.trim() || (event as any).isComposing) return;
            highlights.set([...highlights.keywords, input.value]); input.value = ''; render(); input.focus();
        });
        wholeWord.addEventListener('change', () => highlights.set(highlights.keywords, wholeWord.checked));
        render(); parent.appendChild(section);
    }
    hide = () => {
        this.closeFlyout();
        if (this.element.hidden) return;
        this.autoOpened = false;
        this.openedByClick = false;
        this.userPinned = false;
        this.element.classList.remove('is-expanded');
        this.element.hidden = true;
        this.cancelFontSize();
        this.syncToggleVisual();
    };
    private canvasClick = (event: MouseEvent) => {
        if (Date.now() < this.map._suppressClickUntil || this.map.editNode?.data.isEdit) return;
        const target = event.target as HTMLElement;
        const element = target.closest?.('.mm-node');
        const node = element && this.map.getNodeById(element.getAttribute('data-id'));
        if (node && this.map.getSelectedNodes().includes(node) && !target.closest('a, .mm-node-menu, .mm-node-bar')) {
            this.closeFlyout();
            if (this.element.hidden) this.switchTab('style');
            this.element.hidden = false;
            this.syncToggleVisual();
            this.update();
        } else if (!element) this.hide();
    };
    private cancelFontSize() {
        clearTimeout(this.sizeTimer); this.sizeTimer = undefined; this.sizeDraft = undefined;
    }
    private sameSizeContext(draft: NonNullable<MindMapPanel['sizeDraft']>) {
        const nodes = this.map.getSelectedNodes(), text = this.textSelection;
        const editor = this.map.editNode?.data.isEdit ? this.map.editNode : undefined;
        return !this.map.isComposing && editor === draft.editor && nodes.length === draft.nodes.length &&
            draft.nodes.every(node => nodes.includes(node) && this.map.getNodeById(node.getId()) === node) &&
            (!draft.text ? !text : !!text && text.node === draft.text.node && text.text === draft.text.text && text.start === draft.text.start && text.end === draft.text.end);
    }
    private scheduleFontSize = () => {
        this.cancelFontSize();
        if (this.pending || this.map.isComposing || this.fontSize.validity.badInput) return;
        const value = this.fontSize.value ? Number(this.fontSize.value) : null;
        if (value !== null && (!Number.isFinite(value) || value < 8 || value > 72)) return;
        const nodes = this.map.getSelectedNodes(); if (!nodes.length) return;
        this.sizeDraft = {nodes, editor: this.map.editNode?.data.isEdit ? this.map.editNode : undefined,
            text: this.textSelection ? {...this.textSelection} : undefined, value};
        this.sizeTimer = setTimeout(() => {
            const draft = this.sizeDraft; this.sizeTimer = undefined; this.sizeDraft = undefined;
            if (draft && this.sameSizeContext(draft)) this.apply('fontSize', draft.value, true);
        }, 500);
    };
    private beginPreset() {
        const nodes = this.map.getSelectedNodes(), saved = this.textSelection;
        if (this.pending || this.savingPreset || this.map.isComposing || (!saved && nodes.length !== 1)) return;
        const draft = this.sizeDraft;
        const draftSize = draft && this.sameSizeContext(draft) ? draft.value : undefined;
        this.cancelFontSize();
        this.presetFields.textContent = '';
        if (saved) {
            const style = readTextStyle(saved.text, saved.start, saved.end, this.map.view?.plugin?.settings.textStylePresets);
            if (draftSize !== undefined) style.fontSize = draftSize ?? undefined;
            this.presetSource = {kind: 'text', selection: saved, fields: renderTextPresetFields(this.presetFields, style)};
        } else {
            if (draftSize !== undefined) this.apply('fontSize', draftSize, true);
            this.map.finishEditingForHistory();
            this.presetSource = {kind: 'node', node: nodes[0], style: snapshotNodeStyle(nodes[0], this.map.setting.nodeStylePresets || [], this.map.setting.defaultNodeStyle)};
        }
        this.presetForm.hidden = false; this.presetError.textContent = ''; this.presetName.value = ''; this.presetName.focus();
    }
    private matchesTextSelection(saved: TextSelection) {
        const selection = this.textSelection;
        return !!selection && selection.node === saved.node && selection.text === saved.text &&
            selection.start === saved.start && selection.end === saved.end && saved.node.data.isEdit &&
            this.map.getNodeById(saved.node.getId()) === saved.node &&
            saved.node.contentEl.innerText.replace(/\r\n/g, '\n') === saved.text;
    }
    private closePreset(focus = false) {
        const source = this.presetSource;
        this.presetForm.hidden = true; this.presetSource = undefined;
        this.presetFields.textContent = '';
        if (!focus) return;
        if (source?.kind === 'text' && this.matchesTextSelection(source.selection)) {
            const {node, start, end} = source.selection;
            node.contentEl.focus({preventScroll: true});
            selectEditorOffsets(node.contentEl, start, end);
        } else this.map.focusAfterHistory();
    }
    private async createPreset() {
        const source = this.presetSource, plugin = this.map.view?.plugin;
        if (!source || !plugin || this.savingPreset || this.map.isComposing) return;
        const name = this.presetName.value.trim();
        if (!validPresetName(name)) { this.presetError.textContent = t('Invalid preset name'); return; }
        if (source.kind === 'text') {
            if (!this.matchesTextSelection(source.selection)) { this.closePreset(); return; }
            const style = source.fields.read();
            if (!style) { this.presetError.textContent = t('Invalid preset values'); return; }
            const preset = {name, ...style};
            const {text, start, end} = source.selection;
            if (!formatTextPreset(text, start, end, preset, plugin.settings.textStylePresets)) {
                this.presetError.textContent = t('Select text outside formatting tags'); return;
            }
            this.savingPreset = true;
            source.fields.element.disabled = this.presetName.disabled = this.presetSubmit.disabled = this.presetCancel.disabled = true;
            try {
                const written = await plugin.updateTextPresets(current => findPreset(current, name) ?
                    undefined : [...current, preset]);
                if (!written) this.presetError.textContent = t('Invalid preset name');
                else if (this.presetSource === source) {
                    const matches = this.matchesTextSelection(source.selection);
                    this.closePreset(matches);
                    if (matches) this.applyTextStyle(source.selection, (text, start, end) =>
                        formatTextPreset(text, start, end, preset, plugin.settings.textStylePresets));
                }
            } catch (_) { this.presetError.textContent = t('Unable to save presets'); }
            finally {
                this.savingPreset = false;
                source.fields.element.disabled = this.presetName.disabled = this.presetSubmit.disabled = this.presetCancel.disabled = false;
                this.update();
            }
            return;
        }
        const presets = plugin.settings.nodeStylePresets || [];
        if (findPreset(presets, name)) { this.presetError.textContent = t('Invalid preset name'); return; }
        if (this.map.getNodeById(source.node.getId()) !== source.node) { this.closePreset(); return; }
        this.savingPreset = true; this.presetSubmit.disabled = true;
        plugin.settings.nodeStylePresets = [...presets, {name, ...source.style}];
        try {
            await plugin.saveSettings();
            // Bind the original node only if it is still the sole selected node.
            const selected = this.map.getSelectedNodes();
            if (this.map.getNodeById(source.node.getId()) === source.node && selected.length === 1 && selected[0] === source.node && !this.textSelection) {
                this.map.setting.nodeStylePresets = plugin.settings.nodeStylePresets;
                this.map.applyStylePreset(name); this.map.focusAfterHistory();
            }
            this.closePreset();
        } catch (_) {
            plugin.settings.nodeStylePresets = presets;
            this.presetError.textContent = t('Unable to save presets');
        } finally { this.savingPreset = false; this.presetSubmit.disabled = false; this.update(); }
    }
    private captureRange = () => {
        const node = this.map.editNode || this.map.selectNode;
        if (!node?.data.isEdit) { this.textSelection = undefined; return; }
        const range = editorSelection(node.contentEl);
        if (range) this.textSelection = {node, ...range};
    };
    private selectionChange = () => {
        if (this.pending) return;
        const node = this.map.editNode || this.map.selectNode;
        if (!node?.data.isEdit || (this.textSelection && this.textSelection.node !== node)) this.textSelection = undefined;
        if (node?.data.isEdit) {
            const range = editorSelection(node.contentEl);
            if (range) this.textSelection = {node, ...range};
            else if (!this.element.contains(this.doc.activeElement)) this.textSelection = undefined;
        }
        this.update();
    };
    private applyTextStyle(saved: TextSelection, style: Parameters<typeof applyEditorStyle>[3], focusSize = false) {
        this.pending = true;
        const started = applyEditorStyle(this.map, saved.node, saved, style, () => {
            this.pending = false; this.selectionChange();
            this.handleEditStateChange({ editing: !!this.map.editNode?.data.isEdit });
            if (focusSize) this.fontSize.focus({preventScroll: true});
        });
        if (!started) { this.pending = false; this.selectionChange(); this.handleEditStateChange({ editing: !!this.map.editNode?.data.isEdit }); }
    }
    private apply(key: string, value?: any, keepSizeFocus = false) {
        if (this.pending || this.map.isComposing) return;
        const saved = this.textSelection;
        const focusSize = keepSizeFocus && this.doc.activeElement === this.fontSize;
        if (saved) {
            const style = key === 'color' ? (value || 'default') : key === 'fontSize' ? 'size:' + (value ?? 'default') : key;
            this.applyTextStyle(saved, style, focusSize);
        } else {
            const nodes = this.map.getSelectedNodes();
            if (!nodes.length) return;
            if (value === undefined) value = !nodes.every(node => !!(effectiveNodeStyle(node, this.map.setting.nodeStylePresets || [], this.map.setting.defaultNodeStyle) as any)[key]);
            this.map.applyLocalNodeStyle({[key]: value}); if (!keepSizeFocus) this.map.focusAfterHistory();
        }
        this.update();
    }
    update = () => {
        if (this.pending) return;
        const ready = !!this.map.root;
        const composing = !!this.map.isComposing;
        const defaultDirect = normalizeLayoutDirection(this.map.setting?.layoutDirect);
        const preservedLayout = !!this.map.layoutPreserved;
        this.layoutSelect.textContent = '';
        const layoutOption = (value: string, text: string) => {
            const el = this.doc.createElement('option'); el.value = value; el.textContent = text; this.layoutSelect.appendChild(el);
        };
        layoutOption('', `${t('Follow default')} (${t(layoutDirectionLabelKey(defaultDirect))})`);
        for (const direct of LAYOUT_DIRECTIONS) layoutOption(direct, t(layoutDirectionLabelKey(direct)));
        this.layoutSelect.value = this.map.pageLayoutDirect || '';
        this.layoutSelect.disabled = !ready || composing || preservedLayout;
        const effectiveDirect = this.map.pageLayoutDirect || defaultDirect;
        if (this.structureTrigger) {
            this.structureTrigger.disabled = !ready || composing || preservedLayout;
            this.structureThumb.innerHTML = this.structureSvg(effectiveDirect);
            this.structureLabel.textContent = t(layoutDirectionLabelKey(effectiveDirect));
        }
        this.layoutTiles.forEach(tile => {
            tile.classList.toggle('is-active', tile.dataset.direct === effectiveDirect);
            tile.disabled = !ready || composing || preservedLayout;
        });
        this.layoutStatus.hidden = !preservedLayout;
        this.layoutStatus.textContent = preservedLayout ? t('Invalid layout data preserved') : '';
        this.expandAllButton.disabled = !ready || composing || !this.map.canExpandAllNodes();
        this.collapseAllButton.disabled = !ready || composing || !this.map.canCollapseAllNodes();
        this.levelButtons.forEach(btn => { btn.disabled = !ready || composing; });
        const themeCfg = this.map.pageTheme || {};
        const activeTheme = themeCfg.preset || DEFAULT_THEME_ID;
        const activeThemeDef = THEME_PRESETS.find(d => d.id === activeTheme) || THEME_PRESETS[0];
        if (this.themeTrigger) {
            this.themeTrigger.disabled = !ready || composing || !!this.map.themePreserved;
            this.themeThumb.innerHTML = this.themeSvg(activeThemeDef.id);
            this.themeLabel.textContent = t(activeThemeDef.labelKey as any);
        }
        this.themeCards.forEach(card => {
            card.classList.toggle('is-active', card.dataset.themeId === activeTheme);
            card.disabled = !ready || composing || !!this.map.themePreserved;
        });
        const activeLine: BranchLineStyle = themeCfg.lineStyle || 'curve';
        (['curve', 'polyline', 'straight'] as const).forEach(style => {
            const btn = this.lineStyleButtons[style];
            if (btn) {
                btn.classList.toggle('is-active', activeLine === style);
                btn.disabled = !ready || composing || !!this.map.themePreserved;
            }
        });
        if (this.rainbowToggle) {
            this.rainbowToggle.checked = themeCfg.rainbow !== false;
            this.rainbowToggle.disabled = !ready || composing || !!this.map.themePreserved;
        }
        if (this.levelDisRange) {
            const lv = themeCfg.levelDis ?? 40;
            this.levelDisRange.value = String(lv);
            if (this.levelDisValue) this.levelDisValue.textContent = `${lv}px`;
            this.levelDisRange.disabled = !ready || composing || !!this.map.themePreserved;
        }
        if (this.nodeDisRange) {
            const nv = themeCfg.nodeDis ?? 8;
            this.nodeDisRange.value = String(nv);
            if (this.nodeDisValue) this.nodeDisValue.textContent = `${nv}px`;
            this.nodeDisRange.disabled = !ready || composing || !!this.map.themePreserved;
        }
        const nodes = ready ? this.map.getSelectedNodes() : [];
        if (this.mobile && !nodes.length && !this.userPinned && this.activeTab === 'style') this.hide();
        const presets = this.map.setting.nodeStylePresets || [];
        if (this.textSelection && (!this.textSelection.node.data.isEdit || this.map.getNodeById(this.textSelection.node.getId()) !== this.textSelection.node)) this.textSelection = undefined;
        if (this.sizeDraft && !this.sameSizeContext(this.sizeDraft)) this.cancelFontSize();
        const saved = this.textSelection;
        const textPresets = this.map.view?.plugin?.settings.textStylePresets || [];
        const textMode = !!saved;
        const disabled = this.map.isComposing || (textMode ? false : !nodes.length);
        const textEmpty = !!saved && !saved.text.slice(saved.start, saved.end).trim();
        this.copyStyleButton.disabled = disabled || (textMode ? textEmpty : nodes.length !== 1);
        this.pasteStyleButton.disabled = disabled || (textMode ? textEmpty || !styleClipboard.text : !styleClipboard.node);
        this.noteSection.hidden = textMode;
        if (!textMode) {
            const single = nodes.length === 1 ? (this.map.grafts?.original(nodes[0]) || nodes[0]) : undefined;
            const note = single ? normalizeNodeNote(single.data.note) || '' : '';
            this.noteEditButton.disabled = !single || composing;
            this.noteEditButton.textContent = t(note ? 'Edit note' : 'Add note');
            this.noteDeleteButton.hidden = !note;
            this.noteDeleteButton.disabled = !single || composing || !note;
            const key = single ? `${single.getId()}::${note}` : '__none__';
            if (key !== this.noteRenderKey) {
                this.noteRenderKey = key;
                const seq = ++this.noteRenderSeq;
                this.notePreview.innerHTML = '';
                this.notePreview.hidden = !note;
                if (note) {
                    const maybePromise = MarkdownRenderer.renderMarkdown(note, this.notePreview, this.map.path || '', null);
                    if (maybePromise && typeof (maybePromise as Promise<void>).then === 'function') {
                        (maybePromise as Promise<void>).then(() => { if (seq !== this.noteRenderSeq) return; });
                    }
                }
            }
        }
        this.heading.textContent = t(textMode ? 'Selected text style' : 'Node style');
        this.status.textContent = textMode ? t('Only selected text is affected') : nodes.length ? t('Selected nodes') + ': ' + nodes.length : t('Select a node to style');
        const presetLabel = t(textMode ? 'Text style preset' : 'Node style preset');
        this.presetHeading.textContent = presetLabel; this.select.setAttribute('aria-label', presetLabel);
        this.select.disabled = disabled || (textMode && !textPresets.length); this.reset.hidden = textMode; this.reset.disabled = disabled;
        this.savePreset.textContent = t(textMode ? 'Save text style as preset' : 'Save node style as preset');
        this.savePreset.disabled = disabled || (saved ? textEmpty : nodes.length !== 1) ||
            !this.map.view?.plugin || this.savingPreset;
        this.savePreset.title = !textMode && nodes.length !== 1 ? t('Select one node to save preset') : this.savePreset.textContent;
        if (this.presetSource) {
            const valid = this.presetSource.kind === 'text' ? this.matchesTextSelection(this.presetSource.selection) :
                !textMode && nodes.length === 1 && nodes[0] === this.presetSource.node;
            if (!valid) this.closePreset();
        }
        this.color.setDisabled(disabled); this.fontSize.disabled = disabled;
        const styles = nodes.map(node => effectiveNodeStyle(node, presets, this.map.setting.defaultNodeStyle));
        const common = (key: string) => styles.length && styles.every(s => (s as any)[key] === (styles[0] as any)[key]) ? (styles[0] as any)[key] : undefined;
        this.widthControls.hidden = textMode;
        this.nodeWidth.disabled = this.autoWidth.disabled = this.codeWrap.disabled = disabled || textMode;
        if (this.doc.activeElement !== this.nodeWidth) this.nodeWidth.value = common('width')?.toString() || '';
        this.codeWrap.checked = common('codeWrap') !== false;
        this.codeWrap.indeterminate = styles.some(s => s.codeWrap === false) && styles.some(s => s.codeWrap !== false);
        this.box.element.hidden = textMode;
        const localLineStyle = (key: 'borderStyle' | 'parentLineStyle' | 'childLineStyle') => {
            const value = (nodes[0]?.data.nodeStyle as LocalNodeStyle | undefined)?.[key];
            return nodes.every(node => node.data.nodeStyle?.[key] === value) ? value : 'mixed';
        };
        this.box.setValue({
            shape: common('shape'), borderColor: common('borderColor'), borderWidth: common('borderWidth'), backgroundColor: common('backgroundColor'),
            borderStyle: localLineStyle('borderStyle'), parentLineStyle: localLineStyle('parentLineStyle'), childLineStyle: localLineStyle('childLineStyle')
        }, disabled || textMode);
        const sizes = nodes.map((node, index) => {
            const explicit = styles[index].fontSize;
            if (typeof explicit === 'number') return explicit;
            const computed = parseFloat(this.doc.defaultView?.getComputedStyle(node.contentEl).fontSize || '');
            return Number.isFinite(computed) && computed > 0 ? computed : (this.map.setting.fontSize || 16);
        });
        const sizeMixed = sizes.some(size => Math.abs(size - sizes[0]) > 0.01);
        const defaultSize = sizes.length && !sizeMixed ? Number(sizes[0].toFixed(2)).toString() : '';
        this.fontSize.placeholder = sizeMixed ? t('Mixed font sizes') : defaultSize ? `${t('Default')} (${defaultSize})` : t('Default');
        this.fontSize.title = sizeMixed ? t('Mixed font sizes') : defaultSize ? `${t('Current font size')}: ${defaultSize} px` : t('Font size');
        if (saved) {
            // Display inline span properties only; a node preset is never a text preset.
            const stack: string[] = [];
            const tags = /<span style="([^"<>]+)">|<\/span>/g;
            let match: RegExpExecArray;
            const before = saved.text.slice(0,saved.start);
            while (match = tags.exec(before)) { if (match[1]) stack.push(match[1]); else stack.pop(); }
            let color = '', size = '';
            stack.forEach(css => {
                const c = /(?:^|;)color:(#[0-9a-f]{6})(?:;|$)/i.exec(css);
                const n = /(?:^|;)font-size:([0-9]+(?:\.[0-9]+)?)px(?:;|$)/.exec(css);
                if (c) color = c[1]; if (n) size = n[1];
            });
            this.color.setValue(color);
            if (!this.sizeDraft && this.doc.activeElement !== this.fontSize) this.fontSize.value = size;
        } else {
            this.color.setValue(common('color'));
            if (!this.sizeDraft && this.doc.activeElement !== this.fontSize) this.fontSize.value = common('fontSize')?.toString() || '';
        }
        for (const key of Object.keys(this.buttons)) {
            const button = this.buttons[key]; button.disabled = disabled;
            let pressed = 'false';
            if (saved) {
                const before = saved.text.slice(0,saved.start), after = saved.text.slice(saved.end), selected = saved.text.slice(saved.start,saved.end);
                const markers: Record<string,string> = {bold:'**',italic:'*',strike:'~~',underline:'<u>'};
                const open = markers[key], close = key === 'underline' ? '</u>' : open;
                pressed = String((before.endsWith(open) && after.startsWith(close)) || (selected.startsWith(open) && selected.endsWith(close)));
            } else if (styles.length) pressed = styles.every(s => !!(s as any)[key]) ? 'true' : styles.some(s => !!(s as any)[key]) ? 'mixed' : 'false';
            button.setAttribute('aria-pressed', pressed);
        }
        this.select.textContent = '';
        const option = (value: string, text: string) => { const el=document.createElement('option'); el.value=value; el.textContent=text; this.select.appendChild(el); };
        if (textMode) {
            option('', t(textPresets.length ? 'Apply text preset' : 'No text presets'));
            textPresets.forEach(preset => option(preset.name, preset.name));
        } else {
            const values = new Set(nodes.map(node => findPreset(presets,node.data.stylePreset)?.name || node.data.stylePreset || ''));
            const mixed = values.size > 1, value = values.values().next().value || '';
            option('',t('No preset')); presets.forEach(p=>option(p.name,p.name));
            if (mixed) option('__mixed__',t('Mixed presets')); else if (value && !findPreset(presets,value)) option(value,t('Missing preset')+': '+value);
            this.select.value = mixed ? '__mixed__' : value;
        }
    };
    private syncEdgeVisibility = () => {
        if (!this.edgeToggle) return;
        const iconOpen = !!this.map.iconPanel?.isOpen;
        const splitOwnsEdge = this.element.hidden && !!this.map.view?.outline?.isSplitOwnedEdge;
        this.edgeToggle.hidden = iconOpen || splitOwnsEdge;
    };
    private syncToggleVisual() {
        const collapsed = this.element.hidden;
        if (this.edgeToggle) {
            this.edgeToggle.classList.toggle('is-collapsed', collapsed);
            this.edgeToggle.setAttribute('aria-expanded', String(!collapsed));
            const label = t(collapsed ? 'Expand mind map panel' : 'Collapse mind map panel');
            this.edgeToggle.title = label;
            this.edgeToggle.setAttribute('aria-label', label);
            this.syncEdgeVisibility();
        }
        this.map.emit?.('panelVisibilityChange', !collapsed);
    }
    private handleNodeSelectClick = () => {
        if (this.mobile || this.pending || this.map.isComposing || this.map.view?.outline?.isSplitVisible) return;
        this.switchTab('style');
        if (this.element.hidden) {
            this.map.iconPanel?.hide?.();
            this.element.hidden = false;
            this.autoOpened = true;
            this.openedByClick = true;
            this.syncToggleVisual();
        }
        this.update();
    };
    private handleEditStateChange = (event?: any) => {
        if (this.mobile || this.pending) return;
        const state = event && typeof event === 'object' && 'detail' in event ? event.detail : event;
        const editing = !!state?.editing || !!this.map.editNode?.data.isEdit;
        if (editing) {
            if (this.map.view?.outline?.isSplitVisible) return;
            this.switchTab('style');
            if (this.element.hidden) {
                this.map.iconPanel?.hide?.();
                this.element.hidden = false;
                this.autoOpened = true;
                this.openedByClick = false;
                this.syncToggleVisual();
                this.update();
            }
        } else if (this.autoOpened && !this.openedByClick && !this.userPinned) {
            this.autoOpened = false;
            this.element.hidden = true;
            this.cancelFontSize();
            this.syncToggleVisual();
        }
    };
    toggle(defaultTab?: 'style' | 'canvas') {
        const opening = this.element.hidden;
        if (!opening && defaultTab && this.activeTab !== defaultTab) {
            this.switchTab(defaultTab);
            this.update();
            return;
        }
        if (opening) {
            this.map.iconPanel?.hide?.();
            if (defaultTab) this.switchTab(defaultTab);
        } else {
            this.closeFlyout();
        }
        this.element.hidden = !opening;
        this.autoOpened = false;
        this.openedByClick = false;
        this.userPinned = opening;
        if (!opening) this.cancelFontSize();
        this.syncToggleVisual();
        if (opening) this.update();
    }
    destroy() {
        this.closeFlyout();
        if (this.updateKeywords) this.map.off('keywordHighlightsChange', this.updateKeywords);
        this.map.off('editStateChange', this.handleEditStateChange);
        this.map.off('nodeSelectClick', this.handleNodeSelectClick);
        this.map.off('canvasBlankClick', this.hide);
        this.map.off('iconPanelVisibilityChange', this.syncEdgeVisibility);
        this.map.off('splitOutlineVisibilityChange', this.syncEdgeVisibility);
        this.edgeToggle?.remove();
        this.cancelFontSize();
        this.map.appEl.removeEventListener('click', this.canvasClick);
        this.doc.removeEventListener('selectionchange', this.selectionChange);
        this.map.off('toolbarChange',this.update); this.map.off('mindMapChange',this.update); this.map.appEl.removeEventListener('input',this.selectionChange); this.element.remove();
    }
}
