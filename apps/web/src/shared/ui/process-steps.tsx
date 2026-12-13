import s from './process-steps.module.css';

export function ProcessSteps({ steps }: { steps: readonly (readonly [string, string])[] }) {
  return (
    <ol className={s.steps}>
      {steps.map(([title, text], index) => (
        <li key={title}>
          <span aria-hidden="true">0{index + 1}</span>
          <h3>{title}</h3>
          <p>{text}</p>
        </li>
      ))}
    </ol>
  );
}
