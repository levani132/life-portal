import { requestWidgetStart, takeWidgetStart, widgetStartFrom } from './training-workout';

describe('the workout widget’s Start (LP-143)', () => {
  it('is taken once, so discarding the workout never starts it again', () => {
    const heard = jest.fn();
    window.addEventListener('lp:widget-start-workout', heard);
    requestWidgetStart({ planId: 'aaaaaaaaaaaaaaaaaaaaaaaa', planWorkoutId: 'bbbbbbbbbbbbbbbbbbbbbbbb' });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(takeWidgetStart()).toEqual({ planId: 'aaaaaaaaaaaaaaaaaaaaaaaa', planWorkoutId: 'bbbbbbbbbbbbbbbbbbbbbbbb' });
    expect(takeWidgetStart()).toBeNull();
  });

  it('reads only well-formed ids from the link', () => {
    expect(widgetStartFrom('?start=aaaaaaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbbbb')).toEqual({ planId: 'aaaaaaaaaaaaaaaaaaaaaaaa', planWorkoutId: 'bbbbbbbbbbbbbbbbbbbbbbbb' });
    expect(widgetStartFrom('?start=nope')).toBeNull();
    expect(widgetStartFrom('?start=a/b.c')).toBeNull();
  });
});
