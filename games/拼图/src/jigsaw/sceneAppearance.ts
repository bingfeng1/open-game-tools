import type Konva from 'konva'

export const BASE_STROKE = 'rgba(43, 30, 18, 0.62)'
const SELECTED_STROKE = '#9e5729'
const HINT_STROKE = '#b97920'

/** 选中或提示时增强轮廓与阴影，其余回到纸板切边的默认外观。 */
export function applyGroupStyle(view: Konva.Group, isHint: boolean, isSelected: boolean): void {
    const style = {
        stroke: isHint ? HINT_STROKE : isSelected ? SELECTED_STROKE : BASE_STROKE,
        strokeWidth: isHint ? 2.5 : isSelected ? 2.5 : 1.1,
        shadowColor: isHint
            ? 'rgba(185, 121, 32, 0.9)'
            : isSelected
              ? 'rgba(255, 172, 68, 0.98)'
              : 'rgba(48, 32, 14, 0.4)',
        shadowBlur: isHint ? 15 : isSelected ? 28 : 5,
        shadowOpacity: isHint ? 0.82 : isSelected ? 0.98 : 0.38,
        shadowOffsetY: isHint ? 4 : isSelected ? 0 : 2,
        shadowOffsetX: 0,
    }
    for (const child of view.getChildren()) {
        if (
            (child.attrs as { edgeMarker?: boolean }).edgeMarker ||
            (child.attrs as { noGroupStyle?: boolean }).noGroupStyle
        ) {
            continue
        }
        child.setAttrs(style)
    }
}
