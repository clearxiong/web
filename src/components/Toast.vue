<script setup>
import { useToast } from '../stores/toast'
import AppIcon from './AppIcon.vue'

const { state, dismiss } = useToast()
</script>

<template>
  <Teleport to="body">
    <div class="toast-stack" aria-live="polite">
      <TransitionGroup name="toast">
        <div v-for="item in state.items" :key="item.id" class="toast-item" :class="item.tone">
          <span class="toast-icon"><AppIcon :name="item.icon" :size="16" /></span>
          <span class="toast-msg">{{ item.message }}</span>
          <button class="toast-close" aria-label="关闭" @click="dismiss(item.id)">
            <AppIcon name="close" :size="13" />
          </button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-stack {
  position: fixed;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 4000;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: min(380px, calc(100vw - 32px));
  pointer-events: none;
}
.toast-item {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 15px 20px;
  border-radius: 4px;
  background: #edf2fc;
  border: 1px solid var(--info-line);
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);
  font-size: 14px;
  color: var(--muted);
}
.toast-item.success {
  background: var(--ok-soft);
  border-color: var(--ok-line);
  color: var(--ok);
}
.toast-item.warn {
  background: var(--warn-soft);
  border-color: var(--warn-line);
  color: var(--warn);
}
.toast-item.error {
  background: var(--danger-soft);
  border-color: var(--danger-line);
  color: var(--danger);
}
.toast-icon {
  display: grid;
  place-items: center;
  color: inherit;
  flex: none;
}
.toast-msg {
  flex: 1;
  line-height: 1.5;
}
.toast-close {
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.7;
  cursor: pointer;
  padding: 2px;
  display: grid;
  place-items: center;
}
.toast-close:hover {
  opacity: 1;
}
.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.22s ease, transform 0.22s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-14px);
}
</style>
