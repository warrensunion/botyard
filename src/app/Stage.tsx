import { useEffect, useRef } from 'react'
import type { Session } from './session.ts'
import { StageScene } from './stage/scene.ts'

export function Stage({ session, picked, onPick }: { session: Session; picked: string | null; onPick: (instance: string | null) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<StageScene | null>(null)

  useEffect(() => {
    const s = (scene.current = new StageScene(host.current!))
    s.onPick = onPick
    session.onLoaded = ({ robot, library, task, bodies, poses }) => s.load(robot, library, task, bodies, poses)
    session.onPoses = (poses, traces) => {
      s.setPoses(poses)
      const sonar = traces.probes.findIndex((p) => p.id.endsWith('.distance'))
      if (sonar >= 0) s.setSonar(traces.latest(sonar) ?? 0)
    }
    session.onArrange = (arranging) => s.arrange(arranging)
    s.arrange(session.arranging)
    session.replayLoaded()
    return () => {
      session.onLoaded = session.onPoses = session.onArrange = null
      s.dispose()
    }
  }, [session, onPick])

  useEffect(() => scene.current?.select(picked), [picked])

  return <div className="stage-view" ref={host} />
}
