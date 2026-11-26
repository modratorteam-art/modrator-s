// Markdown renderer for the support assistant's answers (RTL, theme tokens only).
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function InquiryMarkdown({ text }: { text: string }) {
  return (
    <div dir="rtl" className="space-y-3 text-right text-sm leading-7 [&_strong]:font-semibold">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h3 className="mt-2 text-base font-bold">{children}</h3>,
          h2: ({ children }) => <h3 className="mt-2 text-base font-bold">{children}</h3>,
          h3: ({ children }) => <h4 className="mt-6 border-b border-border pb-1 text-base font-bold text-primary first:mt-0">{children}</h4>,
          p: ({ children }) => <p dir="rtl" className="whitespace-pre-wrap text-right">{children}</p>,
          ul: ({ children }) => <ul className="list-disc space-y-1 ps-5">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal space-y-1 ps-5">{children}</ol>,
          a: ({ children, href }) => <a href={href} target="_blank" rel="noreferrer" className="text-link underline">{children}</a>,
          code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 text-xs">{children}</code>,
          blockquote: ({ children }) => <blockquote className="rounded-lg border-s-4 border-primary/40 bg-muted/60 px-3 py-2 text-foreground">{children}</blockquote>,
          table: ({ children }) => <div className="overflow-x-auto"><table className="w-full border-collapse text-xs">{children}</table></div>,
          th: ({ children }) => <th className="border border-border bg-muted px-2 py-1 text-start font-semibold">{children}</th>,
          td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
