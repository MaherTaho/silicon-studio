import { useState } from 'react';
import { STORIES } from '../model/stories';
import { useStore } from '../state/StoreContext';
import type { LabId } from '../model/types';
import { Icon } from '../ui/Icon';

export function StoryBrief({ lab }: { lab: LabId }) {
  const { project, setPrediction, navigate } = useStore();
  const [open, setOpen] = useState(false);
  const story = STORIES[lab];
  const answer = project.progress.predictions[lab];

  return (
    <section className={`brief story-brief ${open ? 'is-open' : ''}`} aria-label="Story guide">
      <button
        className="brief-summary"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="brief-kicker">
          <Icon name="book" size={14} /> Story
        </span>
        <span className="brief-mission">{story.mission}</span>
        <span className="brief-toggle">
          {open ? 'Hide guide' : 'Open guide'} <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
        </span>
      </button>
      {open && (
        <div className="brief-grid">
          <div className="brief-block brief-concept">
            <span className="eyebrow">The idea in plain English</span>
            <p>{story.concept}</p>
          </div>
          <div className="brief-block">
            <span className="eyebrow">Predict</span>
            <p className="brief-prompt">{story.prediction.prompt}</p>
            <div className="prediction-options" role="group" aria-label="Prediction choices">
              {story.prediction.options.map((option, index) => {
                const chosen = answer?.answerIndex === index;
                const isCorrect = index === story.prediction.correctIndex;
                return (
                  <button
                    key={option}
                    className={`prediction-btn ${chosen ? (isCorrect ? 'correct' : 'wrong') : ''} ${
                      answer && isCorrect ? 'reveal-correct' : ''
                    }`}
                    onClick={() => setPrediction(lab, index, isCorrect)}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
            {answer && (
              <p className={`prediction-result ${answer.correct ? 'good' : 'bad'}`}>
                <Icon name={answer.correct ? 'check' : 'info'} size={14} />
                {answer.correct ? 'Correct. ' : 'Not quite. '}
                {story.prediction.explanation}
              </p>
            )}
          </div>
          <div className="brief-block">
            <span className="eyebrow">Experiment</span>
            <p>{story.experiment}</p>
          </div>
          <div className="brief-block">
            <span className="eyebrow">Test</span>
            <p>{story.test}</p>
          </div>
          <div className="brief-block brief-next">
            <span className="eyebrow">Next step</span>
            <p>{story.nextStep}</p>
            {story.nextLab && (
              <button className="btn btn-ghost btn-small" onClick={() => navigate(story.nextLab!)}>
                {story.nextLabel ?? 'Continue'} <Icon name="arrow-right" size={14} />
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
