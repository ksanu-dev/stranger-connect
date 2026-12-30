export function Landing() {
  const features = [
    [
      '🎲',
      'Random matching',
      'A concept for connecting people through conversations.'
    ],
    [
      '🤝',
      'Friends & reconnect',
      'Explore how a social connection system can work.'
    ],
    [
      '🛡️',
      'Safety first',
      'Privacy, respectful communication and user safety matter.'
    ],
    [
      '🤖',
      'AI chat companion',
      'Explore the idea of an AI-powered conversation companion.'
    ],
  ];

  return (
    <div className="landing">
      <section className="hero">
        <h1>
          Say hello to <em>something new</em>.
        </h1>

        <p>
          Stranger Connect is a project exploring modern
          online communication and social connections.
        </p>

        <div className="row center">
          <span className="btn primary big">
            Project Preview
          </span>
        </div>
      </section>

      <section className="grid">
        {features.map(([icon, title, text]) => (
          <article className="card feature" key={title}>
            <span>{icon}</span>
            <h3>{title}</h3>
            <p className="muted">{text}</p>
          </article>
        ))}
      </section>

      <p className="muted center-text">
        Your privacy and online safety should always come first.
      </p>
    </div>
  );
}
