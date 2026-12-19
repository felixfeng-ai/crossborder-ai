import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Components } from 'react-markdown'

/**
 * Markdown - LLM 输出渲染组件
 *
 * react-markdown 默认不渲染原始 HTML（LLM 输出不可信 → 天然防 XSS）。
 * 样式走品牌琥珀金主题：标题带主色左竖线、表格带边框、列表缩进。
 */

const components: Components = {
  h1: ({ node, ...props }) => <h1 className="mt-4 mb-2 text-lg font-semibold leading-7 text-primary" {...props} />,
  h2: ({ node, ...props }) => (
    <h2 className="mt-4 mb-2 border-l-2 border-primary/40 pl-2.5 text-[15px] font-semibold leading-6" {...props} />
  ),
  h3: ({ node, ...props }) => <h3 className="mt-3 mb-1.5 text-sm font-semibold leading-6" {...props} />,
  h4: ({ node, ...props }) => <h4 className="mt-2.5 mb-1 text-sm font-semibold" {...props} />,
  p: ({ node, ...props }) => <p className="my-2 text-sm leading-6 break-words" {...props} />,
  table: ({ node, ...props }) => (
    <div className="my-3 overflow-x-auto border border-border">
      <table className="w-full border-collapse text-[13px]" {...props} />
    </div>
  ),
  thead: ({ node, ...props }) => <thead className="bg-muted" {...props} />,
  tr: ({ node, ...props }) => <tr className="even:bg-muted/30" {...props} />,
  th: ({ node, ...props }) => (
    <th className="border-b border-r border-border px-3 py-2 text-left font-medium whitespace-nowrap last:border-r-0" {...props} />
  ),
    td: ({ node, ...props }) => <td className="border-b border-r border-border px-3 py-2 align-top last:border-r-0" {...props} />,
  ul: ({ node, ...props }) => <ul className="my-2 list-disc space-y-1 pl-5" {...props} />,
  ol: ({ node, ...props }) => <ol className="my-2 list-decimal space-y-1 pl-5" {...props} />,
  li: ({ node, ...props }) => <li className="text-sm leading-6" {...props} />,
  blockquote: ({ node, ...props }) => (
    <blockquote className="border-l-2 border-primary/40 pl-3 my-2 text-muted-foreground" {...props} />
  ),
  code: ({ node, ...props }) => <code className="bg-muted px-1 py-0.5 rounded text-xs" {...props} />,
  pre: ({ node, ...props }) => (
    <pre className="bg-muted p-3 rounded-lg overflow-x-auto text-xs my-2" {...props} />
  ),
  strong: ({ node, ...props }) => <strong className="font-semibold" {...props} />,
  a: ({ node, ...props }) => (
    <a target="_blank" rel="noopener noreferrer" className="text-primary underline break-all" {...props} />
  ),
}

export default function Markdown({
  content,
  inverted = false,
}: {
  content: string
  /** 置于主色底气泡内（如用户消息 bg-primary）时置 true。
   *  此时链接若仍用 text-primary 会与背景同色而不可见，需改为反色。 */
  inverted?: boolean
}) {
  return (
    // text-foreground：body 的 @apply text-foreground 未编译，裸文本会回退黑色看不清，这里显式声明
    // [&_a:] 后代选择器特异性(0,1,1)高于 a 自身的 .text-primary(0,1,0)，可稳定覆盖链接颜色
    <div
      className={`text-sm leading-6 ${
        inverted
          ? 'text-primary-foreground [&_a]:text-primary-foreground [&_code]:bg-black/10 [&_pre]:bg-black/10'
          : 'text-foreground'
      }`}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  )
}
