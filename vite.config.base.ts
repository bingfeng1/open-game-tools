import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'

/**
 * Windows 的系统 TEMP 可能被杀毒软件、索引器或调试终端短暂占用，
 * 导致 esbuild 清理它在 %TEMP% 下创建的大临时文件时报 Access is denied。
 * 构建时改用项目自己的 node_modules/.cache 目录，避免依赖系统 TEMP 的瞬时状态。
 */
function useProjectLocalEsbuildTemp(): void {
    if (process.env.npm_lifecycle_event !== 'build') {
        return
    }
    const tempDir = resolve(process.cwd(), 'node_modules', '.cache', 'esbuild-temp')
    try {
        mkdirSync(tempDir, { recursive: true })
        process.env.TEMP = tempDir
        process.env.TMP = tempDir
    } catch {
        // 如果本地缓存目录不可写，继续使用系统 TEMP，让原始错误正常暴露。
    }
}

useProjectLocalEsbuildTemp()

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
