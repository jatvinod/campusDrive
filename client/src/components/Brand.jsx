import { Link } from 'react-router-dom';

/**
 * Sanvii wordmark used wherever the product used to say "Campus Drive".
 * variant: "full" | "mark" | "stacked"
 */
export default function Brand({
  to = '/',
  variant = 'full',
  subtitle = null,
  className = '',
  onClick,
  as = null,
}) {
  const classes = ['sanvii-brand', `sanvii-brand--${variant}`, className].filter(Boolean).join(' ');
  const inner = (
    <>
      <img
        className="sanvii-brand-img"
        src={variant === 'mark' ? '/sanvii-mark.png' : '/sanvii-logo.png'}
        alt="Sanvii Techmet"
      />
      {subtitle ? <small className="sanvii-brand-sub">{subtitle}</small> : null}
    </>
  );

  if (as === 'div' || to === null) {
    return <div className={classes}>{inner}</div>;
  }

  return (
    <Link to={to} className={classes} onClick={onClick}>
      {inner}
    </Link>
  );
}
