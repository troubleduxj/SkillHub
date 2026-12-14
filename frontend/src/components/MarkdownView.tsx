import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export function MarkdownView({ content }: { content: string }) {
  // Strip YAML frontmatter delimiter block for clean prose rendering
  const cleaned = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  return (
    <div className="skill-prose">
      <Markdown remarkPlugins={[remarkGfm]}>{cleaned}</Markdown>
    </div>
  );
}
