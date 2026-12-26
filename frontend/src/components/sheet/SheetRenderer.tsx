import { useId, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type {
  Entity,
  EntityField,
  FieldType,
  FieldValue,
  SheetBlock,
  SheetContainer,
  SheetLayout,
  SheetRegion,
  SheetSection,
  TemplateFieldDef,
} from "../../api/types";
import { fieldLabelFor } from "../../lib/fieldLabels";
import { allBlocks } from "./designer/layoutOps";
import { parseDependencies } from "./widgets/formula";
import { defaultWidgetForFieldType, WIDGET_META } from "./widgets/registry";
import { WidgetView, type WidgetContext } from "./widgets/WidgetView";

type SheetMode = "compact" | "full" | "print" | "fill";

interface SheetRendererProps {
  entity: Entity;
  layout: SheetLayout;
  /** Template labels take precedence over the entity's own field labels. */
  fieldDefs: TemplateFieldDef[];
  mode: SheetMode;
  /** Only meaningful in `fill` mode — renders real inputs bound to field
   * values instead of read-only text. The layout itself is NEVER mutated
   * from here regardless of mode: there is no drag-and-drop or layoutOps
   * call anywhere in this component tree, by construction, not by a UI
   * lock — "заполнять можно, раскладку менять нельзя" from the design.
   *
   * `fieldType` comes from the template's def, so a handler can *append* a
   * field the entity does not carry yet (see applyFieldValue) instead of
   * dropping the edit on the floor. */
  onFieldChange?: (key: string, value: FieldValue, fieldType: FieldType) => void;
  /** Extra rows can edit their own label and may share a key. */
  onExtraFieldsChange?: (fields: EntityField[]) => void;
}

/** Renders an entity through a template's sheet layout, built from a flat
 * list of user-ordered Regions (band | columns | tabs — see api/types.ts).
 * One layout drives four surfaces via `mode`: `compact` (drawer — single
 * column, everything stacked), `full` (modal — columns side by side, tabs
 * switchable), `print` (like full, but every tab stacked instead of
 * switchable) and `fill` (the entity editor — like full, but editable). */
export function SheetRenderer({
  entity,
  layout,
  fieldDefs,
  mode,
  onFieldChange,
  onExtraFieldsChange,
}: SheetRendererProps) {
  const { t } = useTranslation();
  const byKey = useMemo(() => {
    const map = new Map<string, EntityField>();
    for (const field of entity.fields) map.set(field.key, field);
    return map;
  }, [entity.fields]);
  const fieldValues = useMemo(() => {
    const values: Record<string, FieldValue> = {};
    for (const field of entity.fields) values[field.key] = field.value;
    return values;
  }, [entity.fields]);
  const defsByKey = useMemo(() => {
    const map = new Map<string, TemplateFieldDef>();
    for (const def of fieldDefs) map.set(def.key, def);
    return map;
  }, [fieldDefs]);

  // "Other fields" exists so a layout can never hide data — but a field is
  // only genuinely unused if nothing references it: not a block's field_key,
  // not a computed formula's dependency, and not a tracker's max_field.
  // Without the last two, every proficiency boolean behind a skill formula
  // got dumped here as a raw true/false list.
  const extras = useMemo(() => {
    const used = new Set<string>();
    for (const block of allBlocks(layout)) {
      if (block.field_key) used.add(block.field_key);
      if (typeof block.config.max_field === "string") {
        used.add(block.config.max_field);
      }
      if (block.formula) {
        try {
          for (const dep of parseDependencies(block.formula)) used.add(dep);
        } catch {
          // Half-typed formula in the designer preview — ignore, the
          // inspector is where a broken formula gets reported.
        }
      }
    }
    return entity.fields
      .map((field, index) => ({ field, index }))
      .filter(({ field }) => !used.has(field.key));
  }, [entity.fields, layout]);

  const regions = layout.regions;
  const headerRegion = regions[0]?.kind === "band" ? regions[0] : null;
  const bodyRegions = headerRegion ? regions.slice(1) : regions;
  const sectionProps: WidgetContext = {
    byKey,
    fieldValues,
    defsByKey,
    entityId: entity.id,
    onFieldChange,
  };

  return (
    <div className={`sheet sheet-${mode}`}>
      <HeaderBand
        entity={entity}
        blocks={headerRegion?.blocks ?? []}
        {...sectionProps}
      />

      <div className="sheet-body">
        {bodyRegions.map((region, i) => (
          <RegionView key={region.id ?? i} region={region} mode={mode} {...sectionProps} />
        ))}

        {extras.length > 0 && (
          <SectionView
            section={{
              title: t("sheet.otherFields"),
              columns: 1,
              blocks: extras.map(({ field }) => ({
                widget: defaultWidgetForFieldType(field.field_type),
                field_key: field.key,
                formula: null,
                colspan: 1,
                config: {},
              })),
            }}
            compact
            renderBlock={(block, i) => {
              // LSS can map two skill names to one key. An extra row still
              // represents one specific stored field, including during edits.
              const { field, index } = extras[i];
              const update = (next: EntityField) =>
                onExtraFieldsChange?.(entity.fields.map((f, j) => j === index ? next : f));
              const widget = renderWidget(block, {
                ...sectionProps,
                byKey: new Map([[field.key, field]]),
                onFieldChange: onExtraFieldsChange
                  ? (_, value) => update({ ...field, value })
                  : onFieldChange,
              });
              if (!onExtraFieldsChange || defsByKey.get(field.key)?.label?.trim()) return widget;
              return (
                <>
                  <label>
                    {t("fields.label")} ({field.key})
                    <input
                      className="sheet-input"
                      value={field.label ?? ""}
                      placeholder={fieldLabelFor({ key: field.key })}
                      onChange={(e) => {
                        const label = e.target.value;
                        update({ ...field, label: label.trim() ? label : null });
                      }}
                    />
                  </label>
                  {widget}
                </>
              );
            }}
            {...sectionProps}
          />
        )}
      </div>
    </div>
  );
}

function renderWidget(block: SheetBlock, context: WidgetContext) {
  const key = block.field_key;
  const meta = WIDGET_META[block.widget];
  // An explicit empty block label hides the caption, even if the field has one.
  if (key != null && block.label == null && !meta.decorative && !meta.formulaBound) {
    const label = fieldLabelFor(context.byKey.get(key) ?? { key }, context.defsByKey);
    return <WidgetView block={{ ...block, label }} {...context} />;
  }
  return <WidgetView block={block} {...context} />;
}

function HeaderBand({
  entity,
  blocks,
  ...pass
}: WidgetContext & { entity: Entity; blocks: SheetBlock[] }) {
  const portrait = blocks.find((b) => b.widget === "image");
  const stats = blocks.filter((b) => b.widget !== "image");
  return (
    <div className="sheet-headerband">
      {portrait && (
        <div className="sheet-hb-portrait">
          {renderWidget(portrait, pass)}
        </div>
      )}
      <div className="sheet-hb-identity">
        <div className="sheet-hb-name">{entity.title}</div>
        <div className="sheet-hb-type">{entity.type}</div>
      </div>
      {stats.length > 0 && (
        <div className="sheet-hb-stats">
          {stats.map((block, i) => (
            <div className="sheet-hb-pill" key={block.id ?? i}>
              {renderWidget(block, pass)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RegionView({
  region,
  mode,
  ...sectionProps
}: WidgetContext & { region: SheetRegion; mode: SheetMode }) {
  const compact = mode === "compact";
  // Declared unconditionally (Rules of Hooks) even though only the "tabs"
  // branch below reads it — the designer's live preview can flip a region's
  // `kind` while this component stays mounted under the same key.
  const [activeIndex, setActiveIndex] = useState(0);
  const tabsId = useId();
  // A region can lose containers (designer preview, a tab deleted) while the
  // active index still points past the end — that rendered an empty tab body
  // with the tab bar showing nothing selected.
  const active = Math.min(activeIndex, Math.max(0, region.containers.length - 1));

  if (region.kind === "band") {
    return (
      <div className="sheet-band-row">
        {region.name && <h4 className="sheet-region-title">{region.name}</h4>}
        <div className="sheet-band-fields">
          {region.blocks.map((block, i) => (
            <div className="sheet-band-field" key={block.id ?? i}>
              {renderWidget(block, sectionProps)}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // columns: side by side in full/fill/print, stacked in compact.
  // tabs: a switchable tab bar in full/fill, every container stacked
  // (with its title as a heading) in compact/print — paper/narrow-drawer
  // have no room for interactive switching.
  const showTabBar = region.kind === "tabs" && (mode === "full" || mode === "fill");
  // Carries each container's index in the region, not its position in the
  // rendered slice: with a tab bar the slice is always length 1, so keying by
  // that index made every tab the same React key. The subtree was then reused
  // across tab switches, and stateful children (rich-text editors) kept the
  // previous tab's document.
  const shownContainers: { container: SheetContainer; index: number }[] = showTabBar
    ? region.containers
        .map((container, index) => ({ container, index }))
        .filter(({ index }) => index === active)
    : region.containers.map((container, index) => ({ container, index }));

  /** Arrow keys move between tabs, Home/End jump to the ends — the WAI-ARIA
   * tabs pattern. Without it the bar was mouse-only: roving focus never
   * existed, every tab was a separate tab stop and none of them responded to
   * a keypress. */
  function onTabKeyDown(e: React.KeyboardEvent, index: number) {
    const last = region.containers.length - 1;
    const target =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? index === last
          ? 0
          : index + 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? index === 0
            ? last
            : index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (target === null) return;
    e.preventDefault();
    setActiveIndex(target);
    // Focus follows selection, as the pattern prescribes for auto-activated
    // tabs — the DM should land inside the tab they just arrowed to.
    e.currentTarget.parentElement
      ?.querySelectorAll<HTMLButtonElement>("[role='tab']")
      [target]?.focus();
  }

  return (
    <div className={region.kind === "columns" ? "sheet-region-columns" : "sheet-region-tabs"}>
      {region.name && !showTabBar && (
        <h4 className="sheet-region-title">{region.name}</h4>
      )}
      {showTabBar && (
        <div className="sheet-tabbar" role="tablist" aria-label={region.name}>
          {region.containers.map((container, i) => (
            <button
              key={container.id ?? i}
              type="button"
              role="tab"
              id={`${tabsId}-tab-${i}`}
              aria-selected={i === active}
              aria-controls={`${tabsId}-panel-${i}`}
              tabIndex={i === active ? 0 : -1}
              className={i === active ? "sheet-tab active" : "sheet-tab"}
              onKeyDown={(e) => onTabKeyDown(e, i)}
              onClick={() => setActiveIndex(i)}
            >
              {container.title ?? region.name}
            </button>
          ))}
        </div>
      )}
      {/* Column count is decided by available width (CSS auto-fit), not by
          `mode` — the same sheet renders in a wide modal, a narrow drawer
          and the designer's preview pane, and only the container knows how
          much room there actually is. */}
      <div className="sheet-columns">
        {shownContainers.map(({ container, index }) => (
          <div
            className="sheet-column"
            key={container.id ?? index}
            {...(showTabBar
              ? {
                  role: "tabpanel",
                  id: `${tabsId}-panel-${index}`,
                  "aria-labelledby": `${tabsId}-tab-${index}`,
                }
              : {})}
          >
            {!showTabBar && container.title && region.containers.length > 1 && (
              <h5 className="sheet-container-title">{container.title}</h5>
            )}
            {container.sections.map((section, si) => (
              <SectionView
                key={section.id ?? `${index}-${si}`}
                section={section}
                compact={compact}
                {...sectionProps}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function SectionView({
  section,
  compact,
  renderBlock,
  ...pass
}: WidgetContext & {
  section: SheetSection;
  compact: boolean;
  renderBlock?: (block: SheetBlock, index: number) => ReactNode;
}) {
  // stat_modifier/dots are small square boxes that pack into a dense
  // auto-fill grid; computed rows are full-width label+checkbox+value rows
  // (see .sheet-computed-row) and must NOT be squeezed into that grid — a
  // section of pure computed skills stays a normal single/multi-column list.
  const isStats =
    section.blocks.length > 0 &&
    section.blocks.every((b) => b.widget === "stat_modifier" || b.widget === "dots");
  // Stats sections auto-fill a dense box grid. Others treat `columns` as a
  // maximum, not a promise: auto-fit drops to fewer columns when the section
  // is narrow, so a 2-column section never overflows a drawer or preview.
  // minmax(0, …) everywhere: a bare `1fr` track has an `auto` minimum, so it
  // refuses to shrink below its content and pushes a horizontal scrollbar
  // into narrow panes. `min(170px, 100%)` keeps the same guarantee for the
  // multi-column case when the section itself is under 170px.
  const template = isStats
    ? null
    : compact || section.columns <= 1
      ? "minmax(0, 1fr)"
      : "repeat(auto-fit, minmax(min(170px, 100%), 1fr))";
  return (
    <section className={isStats ? "sheet-section sheet-section-stats" : "sheet-section"}>
      {section.title && <h4 className="sheet-section-title">{section.title}</h4>}
      <div
        className="sheet-grid"
        style={template ? { gridTemplateColumns: template } : undefined}
      >
        {section.blocks.map((block, i) => {
          const span = Math.max(1, block.colspan);
          return (
            <div
              key={block.id ?? i}
              className={`sheet-block sheet-block-${block.widget}`}
              style={span > 1 ? { gridColumn: `span ${span}` } : undefined}
            >
              {renderBlock ? renderBlock(block, i) : renderWidget(block, pass)}
            </div>
          );
        })}
      </div>
    </section>
  );
}
