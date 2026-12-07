interface RequestNoticeProps {
  message?: string;
  onRetry?: () => void;
}

export function RequestNotice({ message, onRetry }: RequestNoticeProps) {
  if (!message) return <p className="notice" role="status">Загрузка прогноза…</p>;
  return (
    <div className="notice error" role="alert">
      <span>{message}</span>
      {onRetry && <button className="button" onClick={onRetry}>Повторить</button>}
    </div>
  );
}
