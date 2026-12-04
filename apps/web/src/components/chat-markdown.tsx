'use client';
import { Fragment, useMemo } from 'react';
import { parseMarkdown, type Inline } from '../lib/chat-markdown';

/**
 * LP-198: the AI coach's answer with its Markdown shown (bold, lists, small tables). Built from
 * React elements only: the model's text is never put into the page as HTML.
 */
export function ChatMarkdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="space-y-2">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return (
              <p key={index} className="font-semibold">
                <Spans parts={block.text} />
              </p>
            );
          case 'paragraph':
            return (
              <p key={index}>
                {block.lines.map((line, at) => (
                  <Fragment key={at}>
                    {at > 0 && <br />}
                    <Spans parts={line} />
                  </Fragment>
                ))}
              </p>
            );
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return (
              <List key={index} start={block.ordered ? block.start : undefined} className={block.ordered ? 'list-decimal space-y-0.5 pl-5' : 'list-disc space-y-0.5 pl-5'}>
                {block.items.map((item, at) => (
                  <li key={at}>
                    <Spans parts={item} />
                  </li>
                ))}
              </List>
            );
          }
          case 'table':
            return (
              // Scrolls sideways inside the bubble; that swipe is not a tab change.
              <div key={index} data-no-tab-swipe className="no-scrollbar -mx-1 overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      {block.head.map((cell, at) => (
                        <th key={at} className="whitespace-nowrap px-1.5 py-1 font-semibold">
                          <Spans parts={cell} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, at) => (
                      <tr key={at} className="border-b border-border/60 last:border-0">
                        {row.map((cell, column) => (
                          <td key={column} className="tabular px-1.5 py-1 align-top">
                            <Spans parts={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'rule':
            return <hr key={index} className="border-border" />;
        }
      })}
    </div>
  );
}

function Spans({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.kind === 'bold' ? (
          <strong key={index} className="font-semibold">
            {part.text}
          </strong>
        ) : part.kind === 'italic' ? (
          <em key={index}>{part.text}</em>
        ) : part.kind === 'code' ? (
          <code key={index} className="rounded bg-ink/10 px-1 text-[0.9em]">
            {part.text}
          </code>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
