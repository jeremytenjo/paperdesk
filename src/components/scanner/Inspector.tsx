import { Check, Blend, Contrast, FileImage, Focus, Layers2, RotateCcw, SlidersHorizontal, Sparkles, Sun, SunDim } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Field, FieldGroup } from '@/components/ui/field'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { defaultSettings, presets } from '@/scanner/model'
import type { Adjustment, Page, Preset, Settings } from '@/scanner/model'

const icons = { original: FileImage, color: Sun, gray: Blend, mono: Contrast, paper: Sparkles }

const controls = [
  { name: 'brightness', label: 'Brightness', icon: Sun },
  { name: 'contrast', label: 'Contrast', icon: Contrast },
  { name: 'sharpness', label: 'Sharpness', icon: Focus },
  { name: 'shadows', label: 'Shadow removal', icon: Layers2 },
  { name: 'threshold', label: 'B&W threshold', icon: SunDim },
] as const

export function Inspector({ page, update }: { page?: Page; update: (settings: Partial<Settings>) => void }) {
  const settings = page?.settings ?? defaultSettings()
  function change(name: Adjustment, value: number | readonly number[]) {
    update({ [name]: typeof value === 'number' ? value : value[0] })
  }
  return (
    <aside className="inspector" aria-label="Scan settings">
      <header className="panel-heading"><SlidersHorizontal size={16} /><h2>Scan settings</h2></header>
      <div className="inspector-body">
        <section aria-labelledby="presets-heading">
          <h3 className="section-label" id="presets-heading">Scan preset</h3>
          <ToggleGroup className="preset-list" orientation="vertical" value={[settings.preset]}
            onValueChange={(values) => { if (values[0]) update({ preset: values[0] as Preset }) }} aria-label="Scan preset">
            {[presets[4], ...presets.slice(0, 4)].map(({ id, label, description }) => {
              const Icon = icons[id]
              return (
                <ToggleGroupItem className="preset-row" key={id} value={id} disabled={!page}>
                  <span className="preset-icon"><Icon /></span>
                  <span className="preset-text"><strong>{label}</strong><small>{description}</small></span>
                  {settings.preset === id && <Check className="preset-check" />}
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
        </section>
        <Separator />
        <section aria-labelledby="adjustments-heading">
          <div className="section-heading">
            <h3 className="section-label" id="adjustments-heading">Adjustments</h3>
            <Button variant="ghost" size="xs" disabled={!page} onClick={() => update(defaultSettings(page?.detected))}>
              <RotateCcw data-icon="inline-start" /> Reset
            </Button>
          </div>
          <FieldGroup className="adjustments">
            {controls.map(({ name, label, icon: Icon }) => {
              const disabled = !page || (name === 'threshold' && settings.preset !== 'mono')
              return <Field className="adjustment" key={name}>
                <div className="adjustment-label">
                  <span><Icon size={13} />{label}</span>
                  <output>{settings[name] > 0 ? '+' : ''}{settings[name]}</output>
                </div>
                <Slider ariaLabel={label} min={name === 'sharpness' ? 0 : -100} max={100} step={1} value={[settings[name]]}
                  disabled={disabled} onValueChange={value => change(name, value)} />
              </Field>
            })}
          </FieldGroup>
        </section>
      </div>
    </aside>
  )
}
