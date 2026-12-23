import type { Difficulty } from './types'

export function formatTime(milliseconds: number): string {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000))
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    }
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function describeError(error: unknown): string {
    return error instanceof Error ? error.message : '刚才没有成功，请再试一次'
}

export function formatSavedAt(timestamp: number): string {
    const date = new Date(timestamp)
    if (Number.isNaN(date.getTime())) {
        return ''
    }
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    const hour = String(date.getHours()).padStart(2, '0')
    const minute = String(date.getMinutes()).padStart(2, '0')
    return `${month}-${day} ${hour}:${minute}`
}


export function difficultyLabel(difficulty: Difficulty): string {
    if (difficulty === 'easy') {
        return '简单模式'
    }
    if (difficulty === 'normal') {
        return '普通模式'
    }
    if (difficulty === 'hell') {
        return '地狱模式'
    }
    return '困难模式'
}

export function hidesProgress(difficulty: Difficulty): boolean {
    return difficulty === 'hard' || difficulty === 'hell'
}
