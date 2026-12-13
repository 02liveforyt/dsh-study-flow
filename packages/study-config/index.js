// 学习流共享配置：所有插件从这里拿「笔记/错题本根目录」，不各自写死路径。
//
// 根目录只有一个来源——study-setup 向导写下的 config.json（数据根目录）。
// 还没初始化时 studyRoot() 返回 null，插件据此显示「还没初始化」，而不是去猜
// 一个默认目录或者崩掉。

import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const NOT_INITIALIZED =
  '学习流还没初始化：先让 agent 跑一次 study_setup（省份、教材版本、年级、选科、段位、错题本目录），' +
  '或者在 DSH_STUDY_HOME/config.json 里补上「数据根目录」。';

export function studyHome() {
  return process.env.DSH_STUDY_HOME || path.join(os.homedir(), '.dsh', 'study');
}

export function readStudyConfig() {
  try {
    const parsed = JSON.parse(readFileSync(path.join(studyHome(), 'config.json'), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** 笔记/错题本根目录；没初始化返回 null。 */
export function studyRoot() {
  const root = readStudyConfig()?.['数据根目录'];
  return typeof root === 'string' && path.isAbsolute(root) ? root : null;
}

/** 拿不到就抛错，错误文案直接给用户看。 */
export function requireStudyRoot() {
  const root = studyRoot();
  if (!root) throw new Error(NOT_INITIALIZED);
  return root;
}
