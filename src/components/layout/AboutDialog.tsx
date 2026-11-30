import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { useT } from '@/i18n'

const TARGET = 'OMNI Link'
const RANDOM_PHASE_MS = 700
const TICK_MS = 50
const CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#$%&*+<=>?@[]^_~!/\\|'

function randomChar(): string {
  return CHARSET.charAt(Math.floor(Math.random() * CHARSET.length))
}

/** 与 splash.html 相同的解码动画：随机刷新，再从左到右每 50ms 锁定一个字符 */
function useDecodeWord() {
  const wordRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const word = wordRef.current
    if (!word) return

    let scrambleTimer = 0
    let lockTimer = 0
    let phaseTimer = 0
    let started = false
    let cancelled = false

    const measureWidths = (chars: string): Record<string, number> => {
      const style = getComputedStyle(word)
      const probe = document.createElement('span')
      probe.style.position = 'absolute'
      probe.style.visibility = 'hidden'
      probe.style.whiteSpace = 'pre'
      probe.style.display = 'inline-block'
      probe.style.letterSpacing = '0'
      probe.style.fontFamily = style.fontFamily
      probe.style.fontSize = style.fontSize
      probe.style.fontWeight = style.fontWeight
      probe.style.fontStretch = style.fontStretch
      probe.style.fontVariationSettings = style.fontVariationSettings
      document.body.appendChild(probe)

      const widths: Record<string, number> = {}
      for (let i = 0; i < chars.length; i += 1) {
        const ch = chars.charAt(i)
        probe.textContent = ch
        widths[ch] = probe.getBoundingClientRect().width
      }
      probe.remove()
      return widths
    }

    const start = () => {
      if (started || cancelled) return
      started = true

      const style = getComputedStyle(word)
      const tracking = parseFloat(style.fontSize) * 0.08
      const targetWidths = measureWidths(TARGET)
      const randomWidths = measureWidths(CHARSET)
      const slots: { el: HTMLSpanElement; target: string; locked: boolean; width: number }[] = []

      for (let i = 0; i < TARGET.length; i += 1) {
        const target = TARGET.charAt(i)
        const el = document.createElement('span')
        el.className = 'about-char'
        const slotWidth = targetWidths[target] + tracking
        el.style.width = `${slotWidth}px`
        if (target === ' ') {
          el.classList.add('space')
          el.textContent = '\u00a0'
        } else {
          el.textContent = randomChar()
        }
        word.appendChild(el)
        slots.push({ el, target, locked: false, width: slotWidth })
      }

      const scramble = () => {
        slots.forEach((slot) => {
          if (slot.locked || slot.target === ' ') return
          const ch = randomChar()
          slot.el.textContent = ch
          const width = randomWidths[ch] || 0
          slot.el.style.transform = width > slot.width ? `scaleX(${slot.width / width})` : ''
        })
      }

      scramble()
      scrambleTimer = window.setInterval(scramble, TICK_MS)

      phaseTimer = window.setTimeout(() => {
        window.clearInterval(scrambleTimer)
        let lockIndex = 0
        lockTimer = window.setInterval(() => {
          const slot = slots[lockIndex]
          if (slot && slot.target !== ' ') {
            slot.el.textContent = slot.target
            slot.el.style.transform = ''
            slot.el.classList.add('locked')
            slot.locked = true
          }
          lockIndex += 1
          if (lockIndex >= slots.length) {
            window.clearInterval(lockTimer)
          }
        }, TICK_MS)
      }, RANDOM_PHASE_MS)
    }

    // 等 Tektur 就绪后再测量，避免用回退字体算出错误槽宽
    if (document.fonts && document.fonts.load) {
      document.fonts.load(`700 ${getComputedStyle(word).fontSize} Tektur`).then(start, start)
    } else {
      start()
    }

    return () => {
      cancelled = true
      window.clearInterval(scrambleTimer)
      window.clearInterval(lockTimer)
      window.clearTimeout(phaseTimer)
      word.replaceChildren()
    }
  }, [])

  return wordRef
}

function AboutPlate() {
  const t = useT()
  const wordRef = useDecodeWord()

  return (
    <div className="about-plate">
      <div className="about-plate-frame" aria-hidden="true" />
      <div className="about-plate-screws" aria-hidden="true" />
      <div className="about-plate-accent" aria-hidden="true" />

      {/* 右上角用关闭按钮替代第四颗螺钉 */}
      <DialogClose
        className="absolute right-2 top-2 z-10 flex size-5 items-center justify-center rounded-sm text-[#6b6b6b] transition-colors hover:bg-black/5 hover:text-[#1b1b1b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={t('common.close')}
      >
        <X className="size-3" />
      </DialogClose>

      <div ref={wordRef} className="about-plate-word" aria-hidden="true" />
      <div className="about-plate-meta">
        {`v${__APP_VERSION__} · ${__APP_AUTHOR__} · `}
        <a href={__APP_REPO_URL__} target="_blank" rel="noreferrer">
          GitHub
        </a>
      </div>

      <DialogTitle className="sr-only">{t('about.title')}</DialogTitle>
      <DialogDescription className="sr-only">
        {t('about.description', { version: __APP_VERSION__, author: __APP_AUTHOR__ })}
      </DialogDescription>
    </div>
  )
}

export function AboutDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="!h-[220px] !w-[400px] !max-w-[400px] !border-0 !bg-transparent !p-0 !shadow-none [&>button]:hidden"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <AboutPlate />
      </DialogContent>
    </Dialog>
  )
}
