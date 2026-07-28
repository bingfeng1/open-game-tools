import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'

/**
 * 创建游戏项目的 Vite 配置
 * @param gameName 游戏名称，用于确定输出目录
 */
export function createGameConfig(gameName: string) {
    return defineConfig({
        plugins: [vue(), viteSingleFile()],
        base: './',
        build: {
            outDir: `../../result/${gameName}`,
            emptyOutDir: true,
        },
    })
}
