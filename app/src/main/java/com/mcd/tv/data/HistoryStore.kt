package com.mcd.tv.data

/**
 * Which settings live in the history file ("mcdtv_history") and how they get there from the main settings
 * file. Pure, so the move is tested without Android storage (HistoryStoreTest). Prefs carries it out.
 */
object HistoryStore {
    /** Watch history and episode progress, one key per profile ("lib_history@p1"). The player saves both every 15 s. */
    val PREFIXES = listOf("lib_history@", "lib_episodes@")

    fun hot(key: String): Boolean = PREFIXES.any { key.startsWith(it) }

    /** [copy]: values to write to the history file. [remove]: keys to take out of the main file afterwards. */
    data class Move(val copy: Map<String, String>, val remove: Set<String>)

    /**
     * The one-time move. Every history key in the main file is removed from it; its value is copied unless the
     * history file already has that key (a move that was cut short keeps the copy already made, which may be newer).
     */
    fun plan(main: Map<String, *>, inHistory: Set<String>): Move {
        val old = main.filter { (k, v) -> hot(k) && v is String }
        val copy = LinkedHashMap<String, String>()
        old.forEach { (k, v) -> if (k !in inHistory) copy[k] = v as String }
        return Move(copy, old.keys)
    }
}
