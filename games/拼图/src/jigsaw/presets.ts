import fernUrl from '../assets/presets/fern.webp'
import lakeUrl from '../assets/presets/lake.webp'

export interface PresetDefinition {
    id: 'fern' | 'lake'
    title: string
    subtitle: string
    url: string
    originalWidth: number
    originalHeight: number
    recommendedTarget: number
}

export const PRESETS: readonly PresetDefinition[] = [
    {
        id: 'fern',
        title: '林间蕨叶',
        subtitle: '浓绿的蕨叶，落在深色石板上',
        url: fernUrl,
        originalWidth: 2880,
        originalHeight: 1620,
        recommendedTarget: 48,
    },
    {
        id: 'lake',
        title: '雾湖远山',
        subtitle: '薄雾里的湖面，与远处的雪山',
        url: lakeUrl,
        originalWidth: 3840,
        originalHeight: 2400,
        recommendedTarget: 96,
    },
]

export function findPreset(id: string): PresetDefinition | undefined {
    return PRESETS.find((preset) => preset.id === id)
}
