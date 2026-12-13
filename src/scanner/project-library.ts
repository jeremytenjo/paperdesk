import useSWR from 'swr'
import { listProjects } from './projects'

export function useProjectLibrary() {
  const { data, error, isLoading, mutate } = useSWR('project-folders', listProjects, { shouldRetryOnError: false })
  const projects = [...(data ?? [])].sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name))
  return { projects, error: error?.message as string | undefined, isLoading, refresh: mutate }
}
