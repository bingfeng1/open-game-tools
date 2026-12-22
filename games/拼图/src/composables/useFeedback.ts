import { ref } from 'vue'
import { describeError } from '../jigsaw/format'

export interface ToastState {
    id: number
    message: string
}

export interface ConfirmDialogState {
    title: string
    message: string
    confirmLabel: string
    cancelLabel: string
    onConfirm: () => void | Promise<void>
}

/** 页面级反馈：轻提示与确认弹层。 */
export function useFeedback() {
    const toast = ref<ToastState | null>(null)
    const confirmDialog = ref<ConfirmDialogState | null>(null)
    let toastTimer: number | undefined

    function showToast(message: string): void {
        if (toastTimer !== undefined) {
            window.clearTimeout(toastTimer)
        }
        toast.value = { id: Date.now(), message }
        toastTimer = window.setTimeout(() => {
            toast.value = null
            toastTimer = undefined
        }, 3400)
    }

    function askConfirm(dialog: ConfirmDialogState): void {
        confirmDialog.value = dialog
    }

    function cancelConfirm(): void {
        confirmDialog.value = null
    }

    async function acceptConfirm(): Promise<void> {
        const dialog = confirmDialog.value
        if (!dialog) {
            return
        }
        confirmDialog.value = null
        try {
            await dialog.onConfirm()
        } catch (error) {
            showToast(describeError(error))
        }
    }

    function dispose(): void {
        if (toastTimer !== undefined) {
            window.clearTimeout(toastTimer)
            toastTimer = undefined
        }
    }

    return { toast, confirmDialog, showToast, askConfirm, cancelConfirm, acceptConfirm, dispose }
}
