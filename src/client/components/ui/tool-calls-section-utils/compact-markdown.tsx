export function CompactMarkdown({ content }: { content: unknown }) {
  if (typeof content === 'string') {
    return <span>{content}</span>;
  }
  if (content && typeof content === 'object' && !Array.isArray(content)) {
    const entries = Object.entries(content as Record<string, unknown>);
    if (entries.length === 0) {
      return <span>-</span>;
    }
    return (
      <ul className="text-xs text-zinc-600 dark:text-zinc-400 list-disc list-inside space-y-0.5">
        {entries.map(([key, value]) => (
          <li key={key} className="whitespace-pre-wrap">
            {String(key)}: {String(value)}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <span className="text-zinc-400 dark:text-zinc-500">
      {String(content ?? '')}
    </span>
  );
}
