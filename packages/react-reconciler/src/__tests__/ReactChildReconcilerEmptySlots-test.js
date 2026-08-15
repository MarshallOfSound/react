/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 * @emails react-core
 * @jest-environment node
 */
'use strict';

// Covers reconciliation of child lists that contain empty slots (null,
// undefined, booleans, '') interleaved with real children. These render
// nothing and must not disturb the identity, state, placement or deletion
// order of their siblings.

let React;
let ReactNoop;
let Scheduler;
let act;
let assertLog;
let assertConsoleErrorDev;
let useState;
let useEffect;
let useLayoutEffect;

describe('ReactChildReconcilerEmptySlots', () => {
  beforeEach(() => {
    jest.resetModules();

    React = require('react');
    ReactNoop = require('react-noop-renderer');
    Scheduler = require('scheduler');
    const InternalTestUtils = require('internal-test-utils');
    act = InternalTestUtils.act;
    assertLog = InternalTestUtils.assertLog;
    assertConsoleErrorDev = InternalTestUtils.assertConsoleErrorDev;
    useState = React.useState;
    useEffect = React.useEffect;
    useLayoutEffect = React.useLayoutEffect;
  });

  // A stateful leaf that remembers the first `name` it was mounted with, so
  // we can tell whether it was preserved or remounted, and that logs its
  // mount/unmount.
  function makeStateful() {
    return function Stateful({name}) {
      const [initial] = useState(name);
      useLayoutEffect(() => {
        Scheduler.log('Mount ' + name);
        return () => {
          Scheduler.log('Unmount ' + name);
        };
      }, []);
      return (
        <span
          prop={name + (initial === name ? '' : ' (was ' + initial + ')')}
        />
      );
    };
  }

  it('preserves state of unkeyed siblings after a slot that toggles between empty and non-empty', async () => {
    const Stateful = makeStateful();
    function App({show, hole}) {
      return (
        <div>
          <Stateful name="A" />
          {show ? <Stateful name="B" /> : hole}
          <Stateful name="C" />
          <Stateful name="D" />
        </div>
      );
    }
    const root = ReactNoop.createRoot();
    await act(() => root.render(<App show={true} />));
    assertLog(['Mount A', 'Mount B', 'Mount C', 'Mount D']);

    const holes = [null, undefined, false, true, ''];
    for (let i = 0; i < holes.length; i++) {
      const hole = holes[i];
      await act(() => root.render(<App show={false} hole={hole} />));
      assertLog(['Unmount B']);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="A" />
          <span prop="C" />
          <span prop="D" />
        </div>,
      );

      // Re-render with the hole still in place. Nothing should change.
      await act(() => root.render(<App show={false} hole={hole} />));
      assertLog([]);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="A" />
          <span prop="C" />
          <span prop="D" />
        </div>,
      );

      await act(() => root.render(<App show={true} />));
      assertLog(['Mount B']);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="A" />
          <span prop="B" />
          <span prop="C" />
          <span prop="D" />
        </div>,
      );
    }
  });

  it('preserves state of keyed siblings after a slot that toggles between empty and non-empty', async () => {
    const Stateful = makeStateful();
    function App({show}) {
      return (
        <div>
          <Stateful key="a" name="A" />
          {show && <Stateful key="b" name="B" />}
          <Stateful key="c" name="C" />
          <Stateful name="D" />
        </div>
      );
    }
    const root = ReactNoop.createRoot();
    await act(() => root.render(<App show={false} />));
    assertLog(['Mount A', 'Mount C', 'Mount D']);
    await act(() => root.render(<App show={false} />));
    assertLog([]);
    await act(() => root.render(<App show={true} />));
    assertLog(['Mount B']);
    await act(() => root.render(<App show={false} />));
    assertLog(['Unmount B']);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <span prop="C" />
        <span prop="D" />
      </div>,
    );
  });

  it('handles holes at the start, middle and end, and adjacent holes', async () => {
    const Stateful = makeStateful();
    // mask is a string of 0/1 for six positional slots.
    function App({mask}) {
      const s = i =>
        mask[i] === '1' ? (
          <Stateful name={'ABCDEF'[i]} />
        ) : i % 2 ? null : (
          false
        );
      return (
        <div>
          {s(0)}
          {s(1)}
          {s(2)}
          {s(3)}
          {s(4)}
          {s(5)}
        </div>
      );
    }
    {
      const Component = App;
      const root = ReactNoop.createRoot();
      await act(() => root.render(<Component mask="111111" />));
      assertLog([
        'Mount A',
        'Mount B',
        'Mount C',
        'Mount D',
        'Mount E',
        'Mount F',
      ]);

      // Holes at start, two adjacent in the middle, and at the end.
      await act(() => root.render(<Component mask="010011" />));
      assertLog(['Unmount A', 'Unmount C', 'Unmount D']);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="B" />
          <span prop="E" />
          <span prop="F" />
        </div>,
      );
      await act(() => root.render(<Component mask="010010" />));
      assertLog(['Unmount F']);
      await act(() => root.render(<Component mask="010010" />));
      assertLog([]);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="B" />
          <span prop="E" />
        </div>,
      );
      // Fill everything back in. B and E keep their state.
      await act(() => root.render(<Component mask="111111" />));
      assertLog(['Mount A', 'Mount C', 'Mount D', 'Mount F']);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="A" />
          <span prop="B" />
          <span prop="C" />
          <span prop="D" />
          <span prop="E" />
          <span prop="F" />
        </div>,
      );
      await act(() => root.render(null));
      assertLog([
        'Unmount A',
        'Unmount B',
        'Unmount C',
        'Unmount D',
        'Unmount E',
        'Unmount F',
      ]);
    }
  });

  it('unmounts an unkeyed stateful component replaced by a hole and remounts it fresh', async () => {
    function Counter({label}) {
      const [count, setCount] = useState(0);
      useEffect(() => {
        Scheduler.log('Mount ' + label);
        return () => Scheduler.log('Unmount ' + label);
      }, [label]);
      Counter.setters[label] = setCount;
      return <span prop={label + ':' + count} />;
    }
    Counter.setters = {};
    function App({showB}) {
      return (
        <div>
          <Counter label="A" />
          {showB ? <Counter label="B" /> : null}
          <Counter label="C" />
        </div>
      );
    }
    const root = ReactNoop.createRoot();
    await act(() => root.render(<App showB={true} />));
    assertLog(['Mount A', 'Mount B', 'Mount C']);
    await act(() => {
      Counter.setters.A(1);
      Counter.setters.B(2);
      Counter.setters.C(3);
    });
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A:1" />
        <span prop="B:2" />
        <span prop="C:3" />
      </div>,
    );
    await act(() => root.render(<App showB={false} />));
    assertLog(['Unmount B']);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A:1" />
        <span prop="C:3" />
      </div>,
    );
    await act(() => root.render(<App showB={true} />));
    assertLog(['Mount B']);
    // B is fresh, A and C kept their state.
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A:1" />
        <span prop="B:0" />
        <span prop="C:3" />
      </div>,
    );
  });

  it('handles a hole next to keyed children that move', async () => {
    const Stateful = makeStateful();
    function App({order, hole, unkeyedFirst}) {
      return (
        <div>
          {unkeyedFirst ? <Stateful name="U" /> : hole}
          {order.map(k => (
            <Stateful key={k} name={k} />
          ))}
          {null}
          <Stateful name="Z" />
        </div>
      );
    }
    // Same but with the keyed children spread positionally rather than in a
    // nested array, so that the hole and the keyed children are siblings in
    // the same reconciliation pass.
    function App2({order, hole, unkeyedFirst}) {
      const keyed = order.map(k => <Stateful key={k} name={k} />);
      while (keyed.length < 3) {
        // Pad with holes so the trailing unkeyed child keeps its index.
        keyed.push(hole);
      }
      return React.createElement(
        'div',
        null,
        unkeyedFirst ? <Stateful name="U" /> : hole,
        ...keyed,
        null,
        <Stateful name="Z" />,
      );
    }
    const variants = [App, App2];
    for (let i = 0; i < variants.length; i++) {
      const Component = variants[i];
      const root = ReactNoop.createRoot();
      await act(() =>
        root.render(
          <Component order={['x', 'y']} hole={null} unkeyedFirst={true} />,
        ),
      );
      assertLog(['Mount U', 'Mount x', 'Mount y', 'Mount Z']);

      // Replace the leading unkeyed child with a hole and swap the keyed ones.
      await act(() =>
        root.render(
          <Component order={['y', 'x']} hole={null} unkeyedFirst={false} />,
        ),
      );
      assertLog(['Unmount U']);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="y" />
          <span prop="x" />
          <span prop="Z" />
        </div>,
      );

      // Keep the hole, swap again, and add a new keyed child in front.
      await act(() =>
        root.render(
          <Component
            order={['w', 'x', 'y']}
            hole={false}
            unkeyedFirst={false}
          />,
        ),
      );
      assertLog(['Mount w']);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="w" />
          <span prop="x" />
          <span prop="y" />
          <span prop="Z" />
        </div>,
      );

      // Remove a keyed child while the hole persists.
      await act(() =>
        root.render(
          <Component order={['w', 'y']} hole={false} unkeyedFirst={false} />,
        ),
      );
      assertLog(['Unmount x']);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="w" />
          <span prop="y" />
          <span prop="Z" />
        </div>,
      );

      // Bring the unkeyed child back in the first slot.
      await act(() =>
        root.render(
          <Component order={['y', 'w']} hole={false} unkeyedFirst={true} />,
        ),
      );
      assertLog(['Mount U']);
      expect(root).toMatchRenderedOutput(
        <div>
          <span prop="U" />
          <span prop="y" />
          <span prop="w" />
          <span prop="Z" />
        </div>,
      );
      await act(() => root.render(null));
      assertLog(['Unmount U', 'Unmount y', 'Unmount w', 'Unmount Z']);
    }
  });

  it("toggles between '' and non-empty text, and boolean children", async () => {
    const Stateful = makeStateful();
    function App({text, flag}) {
      return (
        <div>
          <Stateful name="A" />
          {text}
          {flag}
          <Stateful name="B" />
          {flag && 'tail'}
        </div>
      );
    }
    const root = ReactNoop.createRoot();
    await act(() => root.render(<App text="" flag={false} />));
    assertLog(['Mount A', 'Mount B']);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <span prop="B" />
      </div>,
    );
    await act(() => root.render(<App text="x" flag={true} />));
    assertLog([]);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />x<span prop="B" />
        tail
      </div>,
    );
    await act(() => root.render(<App text="" flag={true} />));
    assertLog([]);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <span prop="B" />
        tail
      </div>,
    );
    await act(() => root.render(<App text={0} flag={false} />));
    assertLog([]);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />0<span prop="B" />
      </div>,
    );
    await act(() => root.render(<App text="" flag={false} />));
    assertLog([]);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <span prop="B" />
      </div>,
    );
  });

  it('replaces an unkeyed host child with a hole and a differently typed sibling in one pass', async () => {
    const Stateful = makeStateful();
    function App({step}) {
      return (
        <div>
          <Stateful name="A" />
          {step === 0 ? <Stateful name="B" /> : null}
          {step === 0 ? <div /> : <p />}
          <Stateful name="D" />
        </div>
      );
    }
    const root = ReactNoop.createRoot();
    await act(() => root.render(<App step={0} />));
    assertLog(['Mount A', 'Mount B', 'Mount D']);
    await act(() => root.render(<App step={1} />));
    assertLog(['Unmount B']);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <p />
        <span prop="D" />
      </div>,
    );
  });

  it('deletes children in sibling order when holes and keyed moves are mixed', async () => {
    // Deletions caused by an empty slot are queued in the same relative
    // (sibling) order as any other deletion in the same pass, so unmount
    // effects fire in sibling order.
    const Stateful = makeStateful();
    function App({step}) {
      if (step === 0) {
        return (
          <div>
            <Stateful name="A" />
            <Stateful key="b" name="B" />
            <Stateful name="C" />
            <Stateful key="d" name="D" />
            <Stateful name="E" />
          </div>
        );
      }
      return (
        <div>
          {null}
          <Stateful key="d" name="D" />
          {false}
          <Stateful key="b" name="B" />
          {undefined}
        </div>
      );
    }
    const root = ReactNoop.createRoot();
    await act(() => root.render(<App step={0} />));
    assertLog(['Mount A', 'Mount B', 'Mount C', 'Mount D', 'Mount E']);
    await act(() => root.render(<App step={1} />));
    assertLog(['Unmount A', 'Unmount C', 'Unmount E']);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="D" />
        <span prop="B" />
      </div>,
    );
    await act(() => root.render(<App step={0} />));
    assertLog(['Mount A', 'Mount C', 'Mount E']);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <span prop="B" />
        <span prop="C" />
        <span prop="D" />
        <span prop="E" />
      </div>,
    );
  });

  it('deletes in sibling order when a hole precedes a keyed mismatch', async () => {
    const Stateful = makeStateful();
    function App({step}) {
      if (step === 0) {
        return (
          <div>
            <Stateful name="A" />
            <Stateful name="B" />
            <Stateful key="c" name="C" />
            <Stateful name="D" />
          </div>
        );
      }
      return (
        <div>
          <Stateful name="A" />
          {null}
          <Stateful key="x" name="X" />
          <Stateful name="D" />
        </div>
      );
    }
    const root = ReactNoop.createRoot();
    await act(() => root.render(<App step={0} />));
    assertLog(['Mount A', 'Mount B', 'Mount C', 'Mount D']);
    await act(() => root.render(<App step={1} />));
    // B (replaced by a hole) unmounts before C (unmatched key), i.e. sibling
    // order, and D keeps its state.
    assertLog(['Unmount B', 'Unmount C', 'Mount X']);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <span prop="X" />
        <span prop="D" />
      </div>,
    );
  });

  it('handles empty slots in iterable children', async () => {
    const Stateful = makeStateful();
    function iterable(items) {
      return {
        [Symbol.iterator]() {
          let i = 0;
          return {
            next() {
              return i < items.length
                ? {value: items[i++], done: false}
                : {value: undefined, done: true};
            },
          };
        },
      };
    }
    function App({show, swap}) {
      const keyed = swap
        ? [<Stateful key="y" name="y" />, <Stateful key="x" name="x" />]
        : [<Stateful key="x" name="x" />, <Stateful key="y" name="y" />];
      return (
        <div>
          {iterable([
            <Stateful name="A" />,
            show ? <Stateful name="B" /> : null,
            false,
            ...keyed,
            <Stateful name="C" />,
            undefined,
          ])}
        </div>
      );
    }
    const root = ReactNoop.createRoot();
    await act(() => root.render(<App show={true} swap={false} />));
    assertConsoleErrorDev([
      'Each child in a list should have a unique "key" prop.\n\n' +
        'Check the render method of `App`. ' +
        'See https://react.dev/link/warning-keys for more information.\n' +
        '    in App (at **)',
    ]);
    assertLog(['Mount A', 'Mount B', 'Mount x', 'Mount y', 'Mount C']);
    await act(() => root.render(<App show={false} swap={false} />));
    assertLog(['Unmount B']);
    await act(() => root.render(<App show={false} swap={true} />));
    assertLog([]);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <span prop="y" />
        <span prop="x" />
        <span prop="C" />
      </div>,
    );
    await act(() => root.render(<App show={true} swap={true} />));
    assertLog(['Mount B']);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <span prop="B" />
        <span prop="y" />
        <span prop="x" />
        <span prop="C" />
      </div>,
    );
  });

  it('still bails to the keyed path for a portal, lazy or fragment at an unkeyed slot', async () => {
    const Stateful = makeStateful();
    const LazyNull = React.lazy(async () => ({default: () => null}));
    function App({middle}) {
      return (
        <div>
          <Stateful name="A" />
          {middle}
          <Stateful name="C" />
        </div>
      );
    }
    const root = ReactNoop.createRoot();
    await act(() => root.render(<App middle={null} />));
    assertLog(['Mount A', 'Mount C']);
    await act(() => root.render(<App middle={[null, false]} />));
    assertLog([]);
    await act(() => root.render(<App middle={<LazyNull />} />));
    assertLog([]);
    await act(() => root.render(<App middle={null} />));
    assertLog([]);
    await act(() =>
      root.render(<App middle={ReactNoop.createPortal(null, {id: 'p'})} />),
    );
    assertLog([]);
    await act(() => root.render(<App middle={undefined} />));
    assertLog([]);
    expect(root).toMatchRenderedOutput(
      <div>
        <span prop="A" />
        <span prop="C" />
      </div>,
    );
  });
});
