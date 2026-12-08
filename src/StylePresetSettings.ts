import { NodeStylePreset, LocalNodeStyle, normalizeNodeStyle, normalizePresets, renamePreset, applyNodeStyle, validPresetName } from './nodeStyles';
import { normalizeTextStyle, TextStyle } from './mindmap/text-presets';
import type MindMapPlugin from './main';
import { t } from './lang/helpers';

/** Preset swatches and the platform color palette share one optional color value. */
export function renderPresetColorPicker(host: HTMLElement, initial: string | undefined, onChange: () => void, live = true) {
    let current = /^#[0-9a-f]{6}$/i.test(initial || '') ? initial!.toLowerCase() : '';
    const group = document.createElement('div'); group.className = 'mm-preset-colors';
    group.setAttribute('role', 'group'); group.setAttribute('aria-label', t('Text color'));
    const title = document.createElement('div'); title.textContent = t('Text color'); group.appendChild(title); host.appendChild(group);
    const swatches = document.createElement('div'); swatches.className = 'mm-preset-swatches'; group.appendChild(swatches);
    const buttons: {element: HTMLButtonElement; color: string}[] = [];
    const options = [['', 'Follow theme'], ['#e53935', 'Red'], ['#fb8c00', 'Orange'], ['#fdd835', 'Yellow'],
        ['#43a047', 'Green'], ['#00897b', 'Teal'], ['#1e88e5', 'Blue'], ['#8e24aa', 'Purple'],
        ['#d81b60', 'Pink'], ['#757575', 'Gray'], ['#212121', 'Black'], ['#ffffff', 'White']];
    options.forEach(([value, label]) => {
        const button = document.createElement('button'); button.type = 'button';
        button.title = t(label as any); button.setAttribute('aria-label', t(label as any));
        if (value) { button.className = 'mm-preset-swatch'; button.style.backgroundColor = value; }
        else { button.className = 'mm-preset-theme-color'; button.textContent = t('Follow theme'); }
        button.addEventListener('click', () => { current = value; update(); onChange(); });
        swatches.appendChild(button); buttons.push({element: button, color: value});
    });
    const custom = document.createElement('label'); custom.className = 'mm-preset-custom-color'; custom.textContent = t('Custom text color');
    const picker = document.createElement('input'); picker.type = 'color'; picker.setAttribute('aria-label', t('Custom text color'));
    custom.appendChild(picker); group.appendChild(custom);
    const update = () => {
        buttons.forEach(({element, color}) => element.setAttribute('aria-pressed', String(current === color)));
        picker.value = current || '#5294e2';
    };
    const chooseCustom = (event: Event) => { current = picker.value.toLowerCase(); update(); if (live || event.type === 'change') onChange(); };
    picker.addEventListener('input', chooseCustom); picker.addEventListener('change', chooseCustom);
    update();
    return {get value() { return current; },
        setValue(value?: string) { current = /^#[0-9a-f]{6}$/i.test(value || '') ? value!.toLowerCase() : ''; update(); },
        setDisabled(disabled: boolean) { buttons.forEach(({element}) => element.disabled = disabled); picker.disabled = disabled; }
    };
}

/** A compact shared editor for node-wide box styling. */
export function renderNodeBoxControls(host: HTMLElement, onChange: (patch: any) => void, connections = false) {
    const element = document.createElement('details'); element.className = 'mm-box-controls'; host.appendChild(element);
    const heading = document.createElement('summary'); heading.textContent = t(connections ? 'Border, fill and connections' : 'Border and fill'); element.appendChild(heading);
    const row = (label: string) => { const el = document.createElement('label'); el.className = 'mm-box-row'; el.textContent = t(label as any); element.appendChild(el); return el; };
    const shape = document.createElement('select'); shape.setAttribute('aria-label', t('Node shape'));
    for (const [value,label] of [['none','No border'],['rectangle','Rectangle'],['rounded','Rounded rectangle'],['pill','Pill']]) {
        const option = document.createElement('option'); option.value = value; option.textContent = t(label as any); shape.appendChild(option);
    }
    row('Node shape').appendChild(shape); shape.addEventListener('change', () => onChange({shape:shape.value}));
    const width = document.createElement('select'); width.setAttribute('aria-label', t('Border thickness'));
    for (const value of [1,2,3,4]) { const option = document.createElement('option'); option.value = String(value); option.textContent = value + ' px'; width.appendChild(option); }
    row('Border thickness').appendChild(width); width.addEventListener('change', () => onChange({borderWidth:Number(width.value)}));
    const patterns: [string, string][] = [['borderStyle', 'Border style']];
    if (connections) patterns.push(['parentLineStyle', 'Parent connection'], ['childLineStyle', 'Child connections']);
    const lineControls = patterns.map(([key, label]) => {
        const select = document.createElement('select');
        select.setAttribute('aria-label', t(label as any));
        for (const [value, text] of [['', 'Default'], ['solid', 'Solid'], ['dashed', 'Dashed'], ['mixed', 'Mixed line styles']]) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = t(text as any);
            option.disabled = value === 'mixed';
            option.hidden = option.disabled;
            select.appendChild(option);
        }
        select.addEventListener('change', () => onChange({[key]: select.value || undefined}));
        row(label).appendChild(select);
        return {key, select};
    });
    const colors: Record<string, {picker: HTMLInputElement; reset: HTMLButtonElement}> = {};
    for (const [key,label,resetLabel] of [['borderColor','Border color','Follow theme'],['backgroundColor','Fill color','Transparent']]) {
        const field = row(label), picker = document.createElement('input'); picker.type = 'color'; picker.setAttribute('aria-label',t(label as any));
        picker.addEventListener('change', () => onChange({[key]:picker.value})); field.appendChild(picker);
        const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = t(resetLabel as any);
        reset.addEventListener('click', () => onChange({[key]:''})); field.appendChild(reset); colors[key] = {picker,reset};
    }
    return {element, setValue(value: any, disabled = false) {
        shape.value = value.shape || 'none'; width.value = String(value.borderWidth || 1);
        shape.disabled = disabled; width.disabled = disabled;
        for (const {key, select} of lineControls) {
            select.value = value[key] || '';
            select.disabled = disabled;
        }
        for (const key of Object.keys(colors)) { const {picker,reset} = colors[key]; picker.value = value[key] || (key === 'borderColor' ? '#333333' : '#ffffff'); picker.disabled = disabled; reset.disabled = disabled; reset.setAttribute('aria-pressed', String(!value[key])); }
    }};
}

/** Defaults stay in plugin settings; notes contain only explicit overrides. */
export function renderDefaultNodeStyleSettings(host: HTMLElement, plugin: any) {
    const section = document.createElement('details'); section.className = 'mm-default-style'; host.appendChild(section);
    const title = document.createElement('summary'); title.textContent = t('Default node style'); section.appendChild(title);
    const description = document.createElement('p'); description.textContent = t('Default node style description'); section.appendChild(description);
    let draft: LocalNodeStyle = {...normalizeNodeStyle(plugin.settings.defaultNodeStyle)};
    const color = renderPresetColorPicker(section, draft.color, () => { draft.color = color.value; changed(); });
    const row = document.createElement('label'); row.className = 'mm-preset-field'; row.textContent = t('Font size'); section.appendChild(row);
    const size = document.createElement('input'); size.type = 'number'; size.min = '8'; size.max = '72'; size.step = 'any'; size.setAttribute('aria-label',t('Font size')); row.appendChild(size);
    const configuredSize = Number(plugin.settings.fontSize);
    const baseSize = Number.isFinite(configuredSize) && configuredSize > 0 ? configuredSize : 16;
    size.placeholder = `${t('Default')} (${baseSize})`;
    size.addEventListener('input', () => {
        if (size.value) draft.fontSize = Number(size.value); else delete draft.fontSize;
        changed();
    });
    const toggles: Record<string,HTMLInputElement> = {};
    for (const [key,label] of [['bold','Bold'],['italic','Italic'],['underline','Underline'],['strike','Strikethrough']]) {
        const labelEl = document.createElement('label'); labelEl.className = 'mm-preset-field'; labelEl.textContent = t(label as any); section.appendChild(labelEl);
        const input = document.createElement('input'); input.type = 'checkbox'; input.setAttribute('aria-label',t(label as any)); labelEl.appendChild(input); toggles[key] = input;
        input.addEventListener('change', () => { (draft as any)[key] = input.checked; changed(); });
    }
    const box = renderNodeBoxControls(section, patch => { draft = {...draft, ...patch}; changed(); }); box.element.open = true;
    const preview = document.createElement('div'); preview.className = 'mm-node mm-preset-preview'; preview.style.fontSize = baseSize + 'px';
    const content = document.createElement('div'); content.className = 'mm-node-content'; content.textContent = t('Preset preview'); preview.appendChild(content); section.appendChild(preview);
    const update = () => applyNodeStyle({containEl:preview,data:{},refreshBox(){}}, [], draft);
    const error = document.createElement('p'); error.className = 'mm-preset-error'; error.setAttribute('role','alert'); section.appendChild(error);
    const save = document.createElement('button'); save.type = 'button'; save.textContent = t('Save default node style'); section.appendChild(save);
    const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = t('Restore original node style'); section.appendChild(reset);
    const changed = () => { box.setValue(draft); update(); save.textContent = t('Save default node style'); error.textContent = ''; };
    const sync = (disabled = false) => {
        color.setValue(draft.color); color.setDisabled(disabled); size.value = draft.fontSize?.toString() || ''; size.disabled = disabled;
        for (const key of Object.keys(toggles)) { toggles[key].checked = !!(draft as any)[key]; toggles[key].disabled = disabled; }
        box.setValue(draft, disabled); update();
    }; sync();
    const commit = async (value: LocalNodeStyle) => {
        const before = plugin.settings.defaultNodeStyle; save.disabled = true; reset.disabled = true; sync(true);
        plugin.settings.defaultNodeStyle = normalizeNodeStyle(value) || {};
        try { await plugin.saveSettings(); draft = {...plugin.settings.defaultNodeStyle}; error.textContent = ''; save.textContent = t('Preset saved'); }
        catch (_) { plugin.settings.defaultNodeStyle = before; error.textContent = t('Unable to save presets'); }
        finally { save.disabled = false; reset.disabled = false; sync(); }
    };
    save.addEventListener('click', () => {
        if (!size.validity.valid) { error.textContent = t('Invalid preset values'); return; }
        void commit(draft);
    });
    reset.addEventListener('click', () => void commit({}));
}

/** Native controls keep this editor usable in both desktop and mobile settings. */
export function renderStylePresetSettings(host: HTMLElement, plugin: any) {
    const section = document.createElement('details'); section.className = 'mm-preset-settings'; host.appendChild(section);
    const title = document.createElement('summary'); title.textContent = t('Node style presets'); section.appendChild(title);
    const description = document.createElement('p'); description.className = 'setting-item-description';
    description.textContent = t('Preset settings description'); section.appendChild(description);
    const list = document.createElement('div'); section.appendChild(list);
    const add = document.createElement('button'); add.type = 'button'; add.textContent = t('Add style preset'); section.appendChild(add);
    const commit = async () => { await plugin.saveSettings(); };
    const draw = () => {
        list.textContent = '';
        const presets: NodeStylePreset[] = plugin.settings.nodeStylePresets;
        title.textContent = t('Node style presets') + ' (' + presets.length + ')';
        presets.forEach(preset => {
            const card = document.createElement('details'); card.className = 'mm-preset-card'; list.appendChild(card);
            const cardTitle = document.createElement('summary'); cardTitle.textContent = preset.name; card.appendChild(cardTitle);
            const form = document.createElement('form'); card.appendChild(form);
            const field = (label: string, type: string, value: string) => {
                const row = document.createElement('label'); row.className = 'mm-preset-field'; row.textContent = label;
                const input = document.createElement('input'); input.type = type; input.value = value; input.setAttribute('aria-label', label);
                row.appendChild(input); form.appendChild(row); return input;
            };
            const name = field(t('Preset name'), 'text', preset.name); name.maxLength = 80;
            let presetColor = preset.color;
            const color = renderPresetColorPicker(form, preset.color === undefined ? plugin.settings.defaultNodeStyle?.color : preset.color, () => { presetColor = color.value; updatePreview(); save.textContent = t('Save preset'); });
            let boxDraft = {shape: preset.shape, borderColor: preset.borderColor, borderStyle: preset.borderStyle, borderWidth: preset.borderWidth, backgroundColor: preset.backgroundColor};
            const box = renderNodeBoxControls(form, patch => { boxDraft = {...boxDraft, ...patch}; updatePreview(); save.textContent = t('Save preset'); });
            box.setValue(boxDraft);
            const size = field(t('Preset font size'), 'number', preset.fontSize?.toString() || ''); size.min = '8'; size.max = '72';
            const configuredSize = Number(plugin.settings.defaultNodeStyle?.fontSize || plugin.settings.fontSize);
            const defaultSize = Number.isFinite(configuredSize) && configuredSize > 0 ? configuredSize : 16;
            let sizeTouched = false; size.addEventListener('input', () => { sizeTouched = true; });
            size.classList.add('mm-preset-font-size');
            size.placeholder = `${t('Default')} (${defaultSize})`;
            size.title = `${t('Global default font size')}: ${defaultSize} px`;
            const sizeHint = document.createElement('div'); sizeHint.className = 'mm-preset-size-hint';
            sizeHint.textContent = `${t('Global default font size')}: ${defaultSize} px`; form.appendChild(sizeHint);
            const toggles: Record<string, HTMLInputElement> = {};
            for (const [key, label] of [['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline'], ['strike', 'Strikethrough']]) {
                const input = field(t(label as any), 'checkbox', ''); input.checked = typeof (preset as any)[key] === 'boolean' ? (preset as any)[key] : !!plugin.settings.defaultNodeStyle?.[key];
                input.indeterminate = typeof (preset as any)[key] !== 'boolean';
                input.title = input.indeterminate ? t('Inherit default text style') : ''; toggles[key] = input;
            }
            const preview = document.createElement('div'); preview.className = 'mm-node mm-preset-preview'; preview.style.fontSize = defaultSize + 'px';
            const content = document.createElement('div'); content.className = 'mm-node-content'; content.textContent = t('Preset preview'); preview.appendChild(content); form.appendChild(preview);
            const error = document.createElement('p'); error.className = 'mm-preset-error'; error.setAttribute('role', 'alert'); form.appendChild(error);
            const draft = (): NodeStylePreset => ({...preset, ...boxDraft, name: name.value.trim(), color: presetColor,
                fontSize: sizeTouched ? (size.value ? Number(size.value) : undefined) : preset.fontSize, bold: toggles.bold.indeterminate ? undefined : toggles.bold.checked, italic: toggles.italic.indeterminate ? undefined : toggles.italic.checked, underline: toggles.underline.indeterminate ? undefined : toggles.underline.checked, strike: toggles.strike.indeterminate ? undefined : toggles.strike.checked});
            const updatePreview = () => {
                const value = normalizePresets([{...draft(), name: 'preview'}])[0];
                applyNodeStyle({containEl: preview, data: {stylePreset: 'preview'}, refreshBox() {}}, [value], plugin.settings.defaultNodeStyle);
            };
            form.addEventListener('input', () => { updatePreview(); save.textContent = t('Save preset'); }); updatePreview();
            const actions = document.createElement('div'); actions.className = 'mm-preset-actions'; form.appendChild(actions);
            const save = document.createElement('button'); save.type = 'submit'; save.textContent = t('Save preset'); actions.appendChild(save);
            const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = t('Delete preset'); actions.appendChild(remove);
            form.addEventListener('submit', async event => {
                event.preventDefault(); const value = draft();
                if ((value.color && !/^#[0-9a-f]{6}$/i.test(value.color)) || (value.fontSize !== undefined && value.fontSize !== null && (!Number.isFinite(value.fontSize) || value.fontSize < 8 || value.fontSize > 72))) {
                    error.textContent = t('Invalid preset values'); return;
                }
                if (!renamePreset(presets, preset, value.name)) { error.textContent = t('Invalid preset name'); return; }
                Object.assign(preset, value, {aliases: preset.aliases});
                save.disabled = true;
                try { await commit(); cardTitle.textContent = preset.name; error.textContent = ''; save.textContent = t('Preset saved'); }
                catch (_) { error.textContent = t('Unable to save presets'); }
                finally { save.disabled = false; }
            });
            remove.addEventListener('click', async () => {
                plugin.settings.nodeStylePresets = presets.filter(p => p !== preset);
                try { await commit(); draw(); } catch (_) { error.textContent = t('Unable to save presets'); }
            });
        });
    };
    add.addEventListener('click', async () => {
        const presets: NodeStylePreset[] = plugin.settings.nodeStylePresets;
        let index = 1; let name: string;
        do { name = t('New style') + ' ' + index++; } while (presets.some(p => p.name === name || p.aliases?.includes(name)));
        presets.push({name});
        await commit(); draw();
        section.open = true;
        const card = list.lastElementChild as HTMLDetailsElement;
        if (card) { card.open = true; card.querySelector('input')?.focus(); }
    });
    draw();
}

export function renderTextPresetFields(host: HTMLElement, style: TextStyle) {
    const doc = host.ownerDocument;
    const fields = doc.createElement('fieldset');
    fields.className = 'mm-text-preset-fields';
    host.appendChild(fields);
    const field = (label: string, type: string) => {
        const row = doc.createElement('label');
        row.className = 'mm-preset-field'; row.textContent = label;
        const input = doc.createElement('input'); input.type = type;
        row.appendChild(input); fields.appendChild(row);
        return input;
    };
    const size = field(t('Font size'), 'number');
    size.min = '8'; size.max = '72'; size.step = 'any';
    size.value = style.fontSize?.toString() || '';
    size.placeholder = t('Keep existing style');
    const useColor = field(t('Set text color'), 'checkbox');
    const color = field(t('Text color'), 'color');
    useColor.checked = !!style.color; color.value = style.color || '#1e88e5';
    color.addEventListener('change', () => { useColor.checked = true; });
    const toggles = {
        bold: field(t('Bold'), 'checkbox'), italic: field(t('Italic'), 'checkbox'),
        underline: field(t('Underline'), 'checkbox'), strike: field(t('Strikethrough'), 'checkbox')
    };
    const keys = ['bold', 'italic', 'underline', 'strike'] as const;
    for (const key of keys) toggles[key].checked = !!style[key];
    const hint = doc.createElement('p');
    hint.className = 'setting-item-description'; hint.textContent = t('Text preset fields description'); fields.appendChild(hint);
    return {
        element: fields,
        read() {
            if (!size.validity.valid) return undefined;
            const value = normalizeTextStyle({fontSize: size.value ? Number(size.value) : undefined,
                color: useColor.checked ? color.value : undefined});
            for (const key of keys) if (toggles[key].checked) value[key] = true;
            return Object.keys(value).length ? value : undefined;
        }
    };
}

export function renderTextPresetSettings(host: HTMLElement, plugin: MindMapPlugin) {
    const doc = host.ownerDocument;
    const section = doc.createElement('details'); section.className = 'mm-preset-settings'; host.appendChild(section);
    const heading = doc.createElement('summary'); heading.textContent = t('Text style presets'); section.appendChild(heading);
    const list = doc.createElement('div'); section.appendChild(list);
    const draw = () => {
        list.textContent = '';
        const presets = plugin.settings.textStylePresets || [];
        if (!presets.length) {
            const empty = doc.createElement('p'); empty.textContent = t('Select text to save a text preset'); list.appendChild(empty);
        }
        for (const preset of presets) {
            const card = doc.createElement('details'); card.className = 'mm-preset-card'; list.appendChild(card);
            const title = doc.createElement('summary'); title.textContent = preset.name; card.appendChild(title);
            const form = doc.createElement('form'); card.appendChild(form);
            const label = doc.createElement('label'); label.className = 'mm-preset-field'; label.textContent = t('Preset name');
            const name = doc.createElement('input'); name.type = 'text'; name.maxLength = 80; name.value = preset.name;
            label.appendChild(name); form.appendChild(label);
            const fields = renderTextPresetFields(form, preset);
            const error = doc.createElement('p'); error.className = 'mm-preset-error'; error.setAttribute('role', 'alert'); form.appendChild(error);
            const actions = doc.createElement('div'); actions.className = 'mm-preset-actions'; form.appendChild(actions);
            const save = doc.createElement('button'); save.type = 'submit'; save.textContent = t('Save preset'); actions.appendChild(save);
            const remove = doc.createElement('button'); remove.type = 'button'; remove.textContent = t('Delete preset'); actions.appendChild(remove);
            const commit = async (style?: TextStyle) => {
                const nextName = name.value.trim();
                if (style && !validPresetName(nextName)) { error.textContent = t('Invalid preset name'); return; }
                fields.element.disabled = name.disabled = save.disabled = remove.disabled = true;
                try {
                    const written = await plugin.updateTextPresets(current => {
                        if (!current.includes(preset)) return undefined;
                        if (!style) return current.filter(item => item !== preset);
                        const next = {name: preset.name, aliases: preset.aliases, ...style};
                        const presets = current.map(item => item === preset ? next : item);
                        return renamePreset(presets, next, nextName) ? presets : undefined;
                    });
                    if (written) draw();
                    else error.textContent = t('Invalid preset name');
                } catch (_) { error.textContent = t('Unable to save presets'); }
                finally { fields.element.disabled = name.disabled = save.disabled = remove.disabled = false; }
            };
            form.addEventListener('submit', event => {
                event.preventDefault();
                const style = fields.read();
                if (style) void commit(style);
                else error.textContent = t('Invalid preset values');
            });
            remove.addEventListener('click', () => void commit());
        }
    };
    draw();
}
