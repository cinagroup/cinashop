<template>
  <view class="open-adv-mask">
    <!-- Each native handler captures this immutable selected-frame lease.
         A delayed tap/change/error must not look up a newer selected card. -->
    <view v-for="frame in [presentation.frame]" :key="frame.lease" class="open-adv-card" role="dialog" aria-modal="true" aria-label="开屏广告" tabindex="0" :data-opening-lease="frame.lease" @keydown.esc.stop.prevent="closeFrame(frame,$event)">
      <view class="open-adv-header">
        <text class="open-adv-label">开屏广告</text>
        <button class="open-adv-close" :aria-label="'跳过广告，剩余 '+remaining+' 秒'" :data-opening-lease="frame.lease" @tap="closeFrame(frame,$event)">跳过 {{ remaining }}s</button>
      </view>
      <swiper v-if="presentation.kind === 'pic'" class="open-adv-swiper" :current="frame.index" :autoplay="false" :circular="false" :data-opening-lease="frame.lease" @change="changeFrame(frame,$event)">
        <swiper-item v-for="(card, index) in presentation.cards" :key="card.position" class="open-adv-slide">
          <image class="open-adv-media" :src="card.source" mode="aspectFit" :aria-label="'广告 '+(index+1)" :data-opening-lease="frame.lease" :data-opening-position="card.position" @tap="followCard(frame,card.position,$event)" @error="failCard(frame,card.position,$event)" />
          <button v-if="card.target && index===frame.index" class="open-adv-link" :data-opening-lease="frame.lease" :data-opening-position="card.position" @tap.stop="followCard(frame,card.position,$event)">查看详情</button>
        </swiper-item>
      </swiper>
      <video
        v-else
        :id="presentation.videoId"
        :key="presentation.videoId"
        class="open-adv-media open-adv-video"
        :src="presentation.source"
        :autoplay="true"
        :muted="true"
        :loop="true"
        :controls="false"
        :show-fullscreen-btn="false"
        :show-center-play-btn="false"
        :enable-progress-gesture="false"
        object-fit="contain"
        :data-opening-lease="frame.lease"
        @play="videoPlaying(frame,$event)"
        @pause="failVideo(frame,$event)"
        @error="failVideo(frame,$event)"
      />
      <view v-if="presentation.kind === 'pic' && presentation.cards.length>1" class="open-adv-controls">
        <button class="open-adv-prev" size="mini" aria-label="上一张广告" :disabled="frame.index===0" :data-opening-lease="frame.lease" @tap="selectFrame(frame,frame.index-1,$event)">上一张</button>
        <view class="open-adv-dots" aria-label="广告选择">
          <button v-for="(card, index) in presentation.cards" :key="card.position" class="open-adv-dot" :class="{'open-adv-dot-selected':index===frame.index}" :aria-label="'广告 '+(index+1)" :aria-pressed="index===frame.index" :data-opening-lease="frame.lease" :data-opening-position="card.position" @tap="selectFrame(frame,index,$event,card.position)">{{ index+1 }}</button>
        </view>
        <button class="open-adv-next" size="mini" aria-label="下一张广告" :disabled="frame.index===presentation.cards.length-1" :data-opening-lease="frame.lease" @tap="selectFrame(frame,frame.index+1,$event)">下一张</button>
      </view>
    </view>
  </view>
</template>
<script setup lang="ts">
import { getCurrentInstance, onBeforeUnmount, onMounted, watch } from 'vue';
import type { HomeOpeningAdPresentation, OpeningAdFrame } from '@/composables/useHomeOpeningAd';
const props = defineProps<{ presentation: HomeOpeningAdPresentation; remaining: number }>();
const instance = getCurrentInstance();
let detachPause: (() => void) | undefined, detachKey: (() => void) | undefined;
let mounted = false;
const initialVideoId = props.presentation.kind === 'video' ? props.presentation.videoId : '';
function pause(id: string) {
  if (!id) return;
  try { uni.createVideoContext(id, instance?.proxy ?? undefined).pause(); } catch { /* Native media is optional. */ }
}
// The renderer captures the frame lexically. When a native host also sends
// its dataset, validate that event identity rather than letting a recycled
// native event slot reinterpret an earlier card as the current selection.
function eventMatches(frame: OpeningAdFrame, event: unknown, position?: number): boolean {
  const dataset = (event as { currentTarget?: { dataset?: Record<string, unknown> } } | null)?.currentTarget?.dataset;
  const matches = (value: unknown, expected: number) => value === undefined || value === expected || value === String(expected);
  return matches(dataset?.openingLease, frame.lease)
    && (position === undefined || matches(dataset?.openingPosition, position));
}
function closeFrame(frame: OpeningAdFrame, event: unknown) { if (eventMatches(frame, event)) frame.close(); }
function changeFrame(frame: OpeningAdFrame, event: unknown) { if (eventMatches(frame, event)) frame.change(event); }
function selectFrame(frame: OpeningAdFrame, index: number, event: unknown, position?: number) {
  if (eventMatches(frame, event, position)) frame.select(index);
}
function followCard(frame: OpeningAdFrame, position: number, event: unknown) { if (eventMatches(frame, event, position)) frame.follow(position); }
function failCard(frame: OpeningAdFrame, position: number, event: unknown) { if (eventMatches(frame, event, position)) frame.imageError(position); }
function failVideo(frame: OpeningAdFrame, event: unknown) { if (eventMatches(frame, event)) frame.videoError(); }
function videoPlaying(frame: OpeningAdFrame, event: unknown) {
  if (eventMatches(frame, event) && !frame.videoPlay()) pause(initialVideoId);
}
function bindEscape(frame: OpeningAdFrame) {
  detachKey?.(); detachKey = undefined;
  // #ifdef H5
  // Opening ads may arrive before the user has focused any element.
  // Keep Escape available with one exact current-card listener.
  if (typeof document !== 'undefined') {
    const host = document;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !frame.current()) return;
      event.preventDefault(); event.stopPropagation(); frame.close();
    };
    host.addEventListener('keydown', key, true);
    detachKey = () => host.removeEventListener('keydown', key, true);
  }
  // #endif
}
watch(() => props.presentation.frame, frame => { if (mounted) bindEscape(frame); }, { flush: 'sync' });
onMounted(() => {
  mounted = true; bindEscape(props.presentation.frame);
  if (initialVideoId) detachPause = props.presentation.frame.bindPause(() => pause(initialVideoId));
});
onBeforeUnmount(() => { mounted = false; detachKey?.(); detachPause?.(); pause(initialVideoId); });
</script>
<style scoped>
.open-adv-mask{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:32rpx;background:rgba(0,0,0,.72);box-sizing:border-box}
.open-adv-card{width:640rpx;max-width:88vw;max-height:88vh;display:flex;flex-direction:column;overflow:hidden;border-radius:24rpx;background:#161616;color:#fff;box-sizing:border-box}
.open-adv-header{display:flex;align-items:center;justify-content:space-between;gap:12rpx;min-height:78rpx;padding:12rpx 22rpx;box-sizing:border-box}
.open-adv-label{font-size:24rpx;color:#e4e4e4}
.open-adv-close,.open-adv-controls button,.open-adv-link{margin:0;color:#fff;background:#333;border-radius:28rpx;font-size:24rpx;line-height:1.3}
.open-adv-close{flex-shrink:0;min-height:62rpx;padding:12rpx 22rpx}
.open-adv-swiper,.open-adv-media{display:block;width:100%;height:680rpx;max-height:60vh;flex-shrink:0;background:#161616}
.open-adv-slide{position:relative}
.open-adv-link{position:absolute;right:16rpx;bottom:16rpx;padding:14rpx 24rpx;min-height:58rpx;background:rgba(0,0,0,.75)}
.open-adv-controls{display:flex;align-items:center;justify-content:space-between;gap:8rpx;padding:14rpx 14rpx;min-height:80rpx;box-sizing:border-box;flex-wrap:wrap}
.open-adv-prev,.open-adv-next{padding:10rpx 12rpx;min-height:56rpx}
.open-adv-controls button:disabled{opacity:.45}
.open-adv-dots{display:flex;justify-content:center;flex:1;gap:8rpx}
.open-adv-dots .open-adv-dot{width:48rpx;height:48rpx;padding:0;border-radius:50%;display:flex;align-items:center;justify-content:center}
.open-adv-dots .open-adv-dot-selected{background:#fff;color:#171717;font-weight:700}
.open-adv-card button::after{border:0}
</style>
