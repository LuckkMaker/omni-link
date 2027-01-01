import { Fragment } from 'react'

/** 行内代码安全渲染：不解析 HTML，不做 innerHTML */
function renderInline(text: string, keyPrefix: string) {
  const parts = text.split('`')
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <code
        key={`${keyPrefix}-${index}`}
        className="rounded bg-muted px-1 py-0.5 font-mono text-xs"
      >
        {part}
      </code>
    ) : (
      <Fragment key={`${keyPrefix}-${index}`}>{part}</Fragment>
    )
  )
}

/**
 * 轻量 Markdown 展示：段落/换行、行内代码、围栏代码块。
 * 模型输出始终按纯文本处理，不使用 dangerouslySetInnerHTML。
 */
export function AiMarkdown({ content }: { content: string }) {
  const segments = content.split(/```/g)
  return (
    <div className="space-y-2 text-sm leading-relaxed break-words">
      {segments.map((segment, index) => {
        if (index % 2 === 1) {
          const lines = segment.replace(/^\r?\n/, '').split('\n')
          let language = ''
          if (lines.length > 0 && /^[\w+#.-]+$/.test(lines[0].trim())) {
            language = lines[0].trim()
            lines.shift()
          }
          const code = lines.join('\n').replace(/\n$/, '')
          return (
            <div
              key={`code-${index}`}
              className="overflow-hidden rounded-md border border-border bg-muted/30"
            >
              {language && (
                <div className="border-b border-border px-2 py-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                  {language}
                </div>
              )}
              <pre className="overflow-x-auto p-2 font-mono text-xs leading-relaxed">
                <code>{code}</code>
              </pre>
            </div>
          )
        }
        if (!segment.trim()) return null
        return (
          <div key={`text-${index}`} className="whitespace-pre-wrap">
            {renderInline(segment, `text-${index}`)}
          </div>
        )
      })}
    </div>
  )
}
